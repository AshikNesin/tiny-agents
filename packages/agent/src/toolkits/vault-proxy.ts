import { VaultError, type VaultBroker } from "../vault";

export interface VaultEgressProxy {
  readonly url: string;
  bindSecret(binding: {
    id?: string;
    secret: string;
    hosts: readonly string[];
    methods?: readonly string[];
    pathPrefixes?: readonly string[];
    headerName?: string;
    headerPrefix?: string;
  }): { id: string; placeholder: string };
  revoke(id: string): void;
}

export interface ProxyVaultBindingSpec {
  handle: string;
  env: string;
  methods?: readonly string[];
  pathPrefixes?: readonly string[];
}

export interface BindVaultSecretsOptions {
  broker: VaultBroker;
  proxy: VaultEgressProxy;
  conversation: number;
  bindings: readonly ProxyVaultBindingSpec[];
  approved?: boolean;
  grantedHandles?: ReadonlySet<string>;
  readOnly?: boolean;
}

export interface BoundVaultProxySession {
  env: Record<string, string>;
  boundHandles: string[];
  revokeAll(): void;
}

export async function bindVaultSecretsToProxy(
  options: BindVaultSecretsOptions,
): Promise<BoundVaultProxySession> {
  const { broker, proxy, conversation, bindings } = options;
  const env: Record<string, string> = {
    HTTP_PROXY: proxy.url,
    HTTPS_PROXY: proxy.url,
    http_proxy: proxy.url,
    https_proxy: proxy.url,
  };
  const listed = await broker.list({ conversation, tool: "http_request" });
  const byHandle = new Map(listed.map((item) => [item.handle, item]));
  const boundIds: string[] = [];
  const boundHandles: string[] = [];

  try {
    for (const spec of bindings) {
      const meta = byHandle.get(spec.handle);
      const primaryHost = meta?.allowedHosts[0];
      if (!meta || !primaryHost) {
        throw new VaultError(
          "refused_origin",
          `Vault item \`${spec.handle}\` has no allowed hosts for proxy binding.`,
        );
      }
      const granted = options.grantedHandles?.has(spec.handle) ?? false;
      await broker.use(
        {
          handle: spec.handle,
          tool: "http_request",
          targetKind: "host",
          target: primaryHost,
          conversation,
          granted,
          approved: options.approved ?? false,
          ...(options.readOnly !== undefined ? { readOnly: options.readOnly } : {}),
        },
        ["value"],
        async (values, item) => {
          const secret = values.value?.reveal();
          if (!secret || item.allowedHosts.length === 0) return;
          const bound = proxy.bindSecret({
            id: `${spec.handle}:${spec.env}`,
            secret,
            hosts: item.allowedHosts,
            ...(spec.methods ? { methods: spec.methods } : {}),
            ...(spec.pathPrefixes ? { pathPrefixes: spec.pathPrefixes } : {}),
            ...(item.inject
              ? {
                  headerName: item.inject.name,
                  headerPrefix: item.inject.format.split("{value}")[0] ?? "",
                }
              : {}),
          });
          boundIds.push(bound.id);
          boundHandles.push(spec.handle);
          env[spec.env] = bound.placeholder;
        },
      );
    }
  } catch (error) {
    for (const id of boundIds) proxy.revoke(id);
    throw error;
  }

  return {
    env,
    boundHandles,
    revokeAll() {
      for (const id of boundIds) proxy.revoke(id);
      boundIds.length = 0;
    },
  };
}
