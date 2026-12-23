import { gatewayCustomBaseUrl } from "@groot/ai";
import {
  detectEndpoint,
  discoverModels,
  resolveCapabilities,
  type DiscoveredModel,
} from "@groot/ai/discovery";
import { MODEL_PROVIDERS } from "@tiny-agents/agent";
import { Boom } from "@groot/core/errors";
import { checkBaseUrl, guardedGet } from "./models.fetch";
import type { DiscoverDTO } from "./models.schema";
import type { DiscoveredModels } from "../../../shared/api/models";
import { parseObject } from "./models.config";
import { accountOrThrow, storedKey } from "./models.records";
import { canonicalEndpoint, outbound, refuseClaudeToken, type Endpoint } from "./models.endpoint";
import type { Kind } from "./models.kinds";

export interface Detected {
  kind: Kind;
  baseUrl: string;
  models: DiscoveredModel[];
}

export async function detectKind(input: {
  baseUrl?: string | null;
  apiKey?: string;
  allowPrivateNetwork: boolean;
  viaProviderId?: string | null;
}): Promise<Detected> {
  if (input.viaProviderId) throw Boom.badRequest("Pick the kind of a gateway's upstream.");
  if (!input.baseUrl) throw Boom.badRequest("Set the endpoint.");
  try {
    const baseUrl = checkBaseUrl(input.baseUrl, input.allowPrivateNetwork);
    return await detectEndpoint({
      baseUrl,
      ...(input.apiKey ? { apiKey: input.apiKey } : {}),
      get: (url, headers) =>
        guardedGet(url, headers, { allowPrivateNetwork: input.allowPrivateNetwork }),
    });
  } catch (error) {
    outbound(error);
  }
}

async function discoverThroughGateway(input: Endpoint): Promise<DiscoveredModel[]> {
  const gateway = await accountOrThrow(input.viaProviderId!);
  const settings = parseObject(gateway.settingsJson);
  const upstream = input.settings?.upstream?.trim();
  if (
    !upstream ||
    typeof settings.accountId !== "string" ||
    typeof settings.gatewayId !== "string"
  ) {
    return [];
  }
  const basePath = input.settings?.basePath?.replace(/^\/+|\/+$/g, "");
  const routeBase = [
    (gateway.baseUrl ?? "https://gateway.ai.cloudflare.com").replace(/\/+$/, ""),
    "v1",
    settings.accountId,
    settings.gatewayId,
    upstream,
    ...(basePath ? [basePath] : []),
  ].join("/");
  const key = await storedKey(gateway);
  try {
    return await discoverModels({
      kind: "openai-chat",
      baseUrl: routeBase,
      headers: key ? { "cf-aig-authorization": `Bearer ${key}` } : {},
      get: (url, headers) => guardedGet(url, headers, { allowPrivateNetwork: false }),
    });
  } catch {
    return [];
  }
}

async function discoverCustomProviders(input: Endpoint): Promise<DiscoveredModel[]> {
  const { accountId, gatewayId } = input.settings ?? {};
  const custom = input.settings?.customProviders ?? [];
  if (!accountId || !gatewayId || custom.length === 0) return [];
  const frontDoor = input.baseUrl ?? "https://gateway.ai.cloudflare.com";
  const lists = await Promise.all(
    custom.map(async (provider) => {
      try {
        const listed = await discoverModels({
          kind: "openai-chat",
          baseUrl: gatewayCustomBaseUrl(frontDoor, { accountId, gatewayId }, provider),
          headers: input.apiKey ? { "cf-aig-authorization": `Bearer ${input.apiKey}` } : {},
          get: (url, headers) => guardedGet(url, headers, { allowPrivateNetwork: false }),
        });
        return listed.map((model) => {
          const resolved = resolveCapabilities(
            "cloudflare-ai-gateway",
            input.baseUrl,
            `${provider.slug}/${model.upstreamId}`,
          );
          const name = resolved.known ? resolved.name : model.name;
          return { ...resolved, name: `${name} (${provider.slug})` };
        });
      } catch {
        return [];
      }
    }),
  );
  return lists.flat();
}

export async function discoverAt(input: Endpoint): Promise<DiscoveredModel[]> {
  if (input.viaProviderId) return discoverThroughGateway(input);
  if (input.kind === "cloudflare-ai-gateway") {
    const [custom, catalog] = await Promise.all([
      discoverCustomProviders(input),
      discoverDirect(input),
    ]);
    return [...custom, ...catalog];
  }
  return discoverDirect(input);
}

export function discoverNew(input: Endpoint): Promise<DiscoveredModel[]> {
  return discoverAt(input);
}

async function discoverDirect(input: Endpoint): Promise<DiscoveredModel[]> {
  const baseUrl = canonicalEndpoint(input);
  try {
    return await discoverModels({
      ...MODEL_PROVIDERS,
      kind: input.kind,
      baseUrl,
      ...(input.apiKey ? { apiKey: input.apiKey } : {}),
      get: (url, headers) =>
        guardedGet(url, headers, {
          allowPrivateNetwork: input.allowPrivateNetwork,
        }),
    });
  } catch (error) {
    outbound(error);
  }
}

export async function discover(input: DiscoverDTO): Promise<DiscoveredModels> {
  refuseClaudeToken(input.apiKey);
  if (input.kind === "auto") {
    const { kind, baseUrl, models } = await detectKind(input);
    return { models, kind, baseUrl };
  }
  const found = await discoverNew({
    ...input,
    kind: input.kind,
    baseUrl: input.baseUrl ?? null,
  });
  return { models: found };
}
