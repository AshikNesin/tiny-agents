import { checkPublicUrl } from "@tiny-agents/sandbox";
import {
  outboundFetch,
  resolvePublic,
  type HostResolver,
  type PinnedFetch,
} from "../node/outbound";
import { secretRedactor } from "../redact";
import type { VaultBroker } from "../vault";

const VAULT_REF_PATTERN = /⟦vault:([a-z0-9][a-z0-9-]{0,63})⟧/g;

export interface CodemodeFetchInput {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface CodemodeFetchDeps {
  broker?: VaultBroker;
  conversation: number;
  timeoutMs: number;
  maxOutputChars: number;
  resolveHost?: HostResolver;
  sendPinned?: PinnedFetch;
}

async function readHopText(
  body:
    | {
        getReader(): {
          read(): Promise<{ done: boolean; value?: Uint8Array }>;
          cancel(): Promise<void>;
        };
      }
    | null
    | undefined,
  maxBytes: number,
): Promise<string> {
  if (!body) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function executeCodemodeFetch(
  call: CodemodeFetchInput,
  deps: CodemodeFetchDeps,
): Promise<{ status: number; body: string }> {
  const outbound = {
    ...(deps.resolveHost ? { resolveHost: deps.resolveHost } : {}),
    ...(deps.sendPinned ? { send: deps.sendPinned } : {}),
  };
  const checked = await resolvePublic(checkPublicUrl(call.url), {
    ...outbound,
    allowPrivateNetwork: false,
  });
  const { url: target } = checked;
  const method = call.method.toUpperCase();
  const readOnly = method === "GET" || method === "HEAD";
  const resolvedHeaders: Record<string, string> = {};
  const refs = new Set<string>();
  const credentialHeaders: string[] = [];

  for (const [k, v] of Object.entries(call.headers ?? {})) {
    const str = String(v);
    resolvedHeaders[k] = str;
    let hasRef = false;
    for (const m of str.matchAll(VAULT_REF_PATTERN)) {
      refs.add(m[1]!);
      hasRef = true;
    }
    if (hasRef) credentialHeaders.push(k);
  }

  const sendChecked = async (headersToSend: Record<string, string>) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
    try {
      const response = await outboundFetch(
        checked,
        {
          method,
          headers: headersToSend,
          ...(call.body !== null ? { body: call.body } : {}),
          signal: controller.signal,
        },
        {
          ...outbound,
          allowPrivateNetwork: false,
          credentialHeaders,
          httpsOnly: refs.size > 0,
        },
      );
      const rawText = await readHopText(response.body, deps.maxOutputChars * 4);
      const text = secretRedactor.scrub(rawText);
      return { status: response.status, body: text.slice(0, deps.maxOutputChars) };
    } finally {
      clearTimeout(timer);
    }
  };

  if (refs.size === 0) return sendChecked(resolvedHeaders);
  if (!deps.broker) throw new Error("Vault is not configured.");

  const handleList = [...refs];
  const resolveAll = async (
    index: number,
    map: Map<string, string>,
  ): Promise<{ status: number; body: string }> => {
    if (index === handleList.length) {
      const headersToSend: Record<string, string> = {};
      for (const [k, v] of Object.entries(resolvedHeaders)) {
        headersToSend[k] = v.replace(
          VAULT_REF_PATTERN,
          (_match, handle: string) => map.get(handle) ?? "",
        );
      }
      return sendChecked(headersToSend);
    }
    const handle = handleList[index]!;
    return deps.broker!.use(
      {
        handle,
        tool: "http_request",
        targetKind: "host",
        target: target.host,
        conversation: deps.conversation,
        granted: false,
        approved: false,
        readOnly,
      },
      ["value"],
      async (values) => {
        const secret = values.value?.reveal() ?? "";
        secretRedactor.register(secret);
        map.set(handle, secret);
        return resolveAll(index + 1, map);
      },
    );
  };
  return resolveAll(0, new Map());
}
