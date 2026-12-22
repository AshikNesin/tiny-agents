import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { checkPublicUrl, isPrivateAddress } from "@tiny-agents/sandbox";
import { pinnedLookup } from "./pinned-lookup";
import { errorText } from "@tiny-agents/std";

export { pinnedLookup };

export type RefusalReason =
  | "invalid"
  | "failed"
  | "private"
  | "unresolved"
  | "too-many-redirects"
  | "insecure-redirect";

export class OutboundRefusedError extends Error {
  readonly reason: RefusalReason;
  readonly url: URL | undefined;
  readonly hop: number;

  constructor(reason: RefusalReason, message: string, at?: { url: URL; hop: number }) {
    super(message);
    this.name = "OutboundRefusedError";
    this.reason = reason;
    this.url = at?.url;
    this.hop = at?.hop ?? 0;
  }
}

export type HostResolver = (hostname: string) => Promise<string[]>;

export interface HopResponse {
  readonly status: number;
  readonly statusText: string;
  readonly ok: boolean;
  readonly url: string;
  readonly headers: { get(name: string): string | null };
  readonly body: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array | undefined }>;
      cancel(): Promise<void>;
    };
    cancel(): Promise<void>;
  } | null;
}

export type PinnedFetch = (
  url: URL,
  addresses: readonly string[],
  init: RequestInit,
) => Promise<HopResponse>;

export interface OutboundPolicy {
  allowPrivateNetwork: boolean;
  credentialHeaders: readonly string[];
  httpsOnly: boolean;
  resolveHost?: HostResolver;
  send?: PinnedFetch;
}

export interface CheckedTarget {
  url: URL;
  addresses: string[];
}

const MAX_REDIRECTS = 5;

const defaultResolve: HostResolver = async (hostname) =>
  (await lookup(hostname, { all: true })).map((entry) => entry.address);

export async function resolvePublic(
  url: URL,
  policy: Pick<OutboundPolicy, "allowPrivateNetwork" | "resolveHost">,
  hop = 0,
): Promise<CheckedTarget> {
  const at = { url, hop };
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new OutboundRefusedError("invalid", "Only http(s) URLs can be requested.", at);
  }
  if (!policy.allowPrivateNetwork) {
    try {
      checkPublicUrl(url.href);
    } catch (error) {
      throw new OutboundRefusedError("private", (error as Error).message, at);
    }
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  try {
    addresses = isIP(host) ? [host] : await (policy.resolveHost ?? defaultResolve)(host);
  } catch (error) {
    throw new OutboundRefusedError(
      "unresolved",
      `Could not resolve ${url.hostname}: ${errorText(error)}`,
      at,
    );
  }
  if (addresses.length === 0) {
    throw new OutboundRefusedError("unresolved", `Could not resolve ${url.hostname}.`, at);
  }
  if (!policy.allowPrivateNetwork && addresses.some((address) => isPrivateAddress(address))) {
    throw new OutboundRefusedError("private", `${url.hostname} resolves to a private address.`, at);
  }
  return { url, addresses };
}

function becomesGet(status: number, method: string): boolean {
  if (status === 303) return method !== "GET" && method !== "HEAD";
  return (status === 301 || status === 302) && method === "POST";
}

function releaseFailed(): void {}

export async function outboundFetch(
  start: CheckedTarget,
  init: RequestInit,
  policy: OutboundPolicy,
): Promise<HopResponse> {
  const send = policy.send ?? pinnedFetch;
  const headers = new Headers(init.headers);
  let target = start;
  let method = (init.method ?? "GET").toUpperCase();
  let body = method === "GET" || method === "HEAD" ? undefined : init.body;
  let credentialsSent = true;
  for (let hop = 0; ; hop++) {
    const response = await send(target.url, target.addresses, {
      ...init,
      method,
      headers,
      body,
      redirect: "manual",
    });
    const redirected = response.status >= 300 && response.status < 400;
    const location = redirected ? response.headers.get("location") : null;
    if (!location || init.redirect === "manual") return response;
    await response.body?.cancel().catch(releaseFailed);
    const next = new URL(location, target.url);
    const at = { url: next, hop: hop + 1 };
    if (hop >= MAX_REDIRECTS) {
      throw new OutboundRefusedError("too-many-redirects", "Too many redirects.", at);
    }
    if (policy.httpsOnly && target.url.protocol === "https:" && next.protocol === "http:") {
      throw new OutboundRefusedError(
        "insecure-redirect",
        `A redirect to ${next.host} left https for plain http.`,
        at,
      );
    }
    if (credentialsSent && next.origin !== start.url.origin) {
      for (const name of policy.credentialHeaders) headers.delete(name);
      credentialsSent = false;
    }
    if (becomesGet(response.status, method)) {
      method = "GET";
      body = undefined;
    }
    target = await resolvePublic(next, policy, hop + 1);
  }
}

export const pinnedFetch: PinnedFetch = async (url, addresses, init) => {
  const { Agent, fetch: undiciFetch } = await import("undici");
  const dispatcher = new Agent({ connect: { lookup: pinnedLookup(addresses) } });
  try {
    return await undiciFetch(url.href, {
      ...(init as Parameters<typeof undiciFetch>[1]),
      dispatcher,
    });
  } finally {
    dispatcher.close().catch(releaseFailed);
  }
};
