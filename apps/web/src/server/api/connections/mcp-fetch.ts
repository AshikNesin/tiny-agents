import { lookup } from "node:dns/promises";
import type { McpFetch } from "@tiny-agents/agent";
import {
  outboundFetch,
  pinnedFetch,
  resolvePublic,
  type HostResolver,
  type OutboundPolicy,
  type PinnedFetch,
} from "@tiny-agents/agent/node";

const resolveHost: HostResolver = async (host) =>
  (await lookup(host, { all: true })).map((entry) => entry.address);

export interface McpFetchOptions {
  allowPrivateNetwork: boolean;
  secretHeader: string | null;
}

export function mcpFetch(
  { allowPrivateNetwork, secretHeader }: McpFetchOptions,
  send: PinnedFetch = pinnedFetch,
): McpFetch {
  const policy: OutboundPolicy = {
    allowPrivateNetwork,
    credentialHeaders: secretHeader ? ["authorization", secretHeader] : ["authorization"],
    httpsOnly: !allowPrivateNetwork,
    resolveHost,
    send,
  };
  return async (input, init = {}) => {
    const target = await resolvePublic(new URL(String(input)), policy);
    const response =
      init.redirect === "manual"
        ? await send(target.url, target.addresses, init)
        : await outboundFetch(target, init, policy);
    return response as unknown as Response;
  };
}
