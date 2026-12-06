import { lookup } from "node:dns/promises";
import type { McpFetch } from "@tiny-agents/agent";
import { pinnedFetch, resolvePublic, type HostResolver } from "@tiny-agents/agent/node";

const resolveHost: HostResolver = async (host) =>
  (await lookup(host, { all: true })).map((entry) => entry.address);

export function mcpFetch(allowPrivateNetwork: boolean): McpFetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const { addresses } = await resolvePublic(url, { allowPrivateNetwork, resolveHost });
    return (await pinnedFetch(url, addresses, init ?? {})) as unknown as Response;
  };
}
