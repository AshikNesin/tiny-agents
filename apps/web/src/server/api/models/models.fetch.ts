import { lookup as dnsLookup } from "node:dns/promises";
import { lookup as dnsLookupCallback, type LookupAddress } from "node:dns";
import { Agent } from "undici";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { isPrivateAddress } from "@tiny-agents/sandbox";

export class OutboundRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutboundRefusedError";
  }
}

export interface OutboundOptions {
  allowPrivateNetwork: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  resolveHost?: HostResolver;
  send?: (url: string, init: RequestInit, dispatcher: unknown) => Promise<Response>;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

export function checkBaseUrl(raw: string, allowPrivateNetwork: boolean): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new OutboundRefusedError("The endpoint is not a valid URL.");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && allowPrivateNetwork)) {
    throw new OutboundRefusedError(
      "The endpoint must use https (http only for a private endpoint you allow).",
    );
  }
  if (url.username || url.password) {
    throw new OutboundRefusedError("The endpoint can't carry credentials.");
  }
  if (url.search || url.hash) {
    throw new OutboundRefusedError("The endpoint can't carry a query or fragment.");
  }
  return url.toString().replace(/\/+$/, "");
}

function guardedLookup(allowPrivateNetwork: boolean): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookupCallback(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, "", 0);
      const list = (addresses as LookupAddress[]) ?? [];
      const refused = !allowPrivateNetwork && list.some((a) => isPrivateAddress(a.address));
      if (refused || list.length === 0) {
        return callback(
          new OutboundRefusedError(
            `${hostname} resolves to a private address. Allow a private endpoint for this account to use it.`,
          ) as NodeJS.ErrnoException,
          "",
          0,
        );
      }
      if ((options as { all?: boolean }).all) {
        return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
      }
      callback(null, list[0]!.address, list[0]!.family);
    });
  };
}

export function guardedGet(
  url: string,
  headers: Record<string, string>,
  options: OutboundOptions,
): Promise<{ status: number; body: string }> {
  checkBaseUrl(new URL(url).origin, options.allowPrivateNetwork);
  const parsed = new URL(url);
  const request = parsed.protocol === "https:" ? httpsRequest : httpRequest;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  return new Promise((resolve, reject) => {
    const req = request(
      parsed,
      {
        method: "GET",
        headers: { accept: "application/json", ...headers },
        lookup: guardedLookup(options.allowPrivateNetwork),
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return reject(new OutboundRefusedError(`The endpoint redirected (HTTP ${status}).`));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy(new OutboundRefusedError("The endpoint's answer is too large."));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new OutboundRefusedError("The endpoint timed out.")));
    req.on("error", reject);
    req.end();
  });
}

export function checkResolvesPublic(url: string, allowPrivateNetwork: boolean): Promise<void> {
  if (allowPrivateNetwork) return Promise.resolve();
  const host = new URL(url).hostname;
  return new Promise((resolve, reject) => {
    guardedLookup(false)(host, { all: true }, (error) => (error ? reject(error) : resolve()));
  });
}

const MAX_REDIRECTS = 5;

const CREDENTIAL_HEADERS = [
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-goog-api-key",
  "cf-aig-authorization",
];

export type HostResolver = (hostname: string) => Promise<string[]>;

const defaultSend = (url: string, init: RequestInit, dispatcher: unknown): Promise<Response> =>
  fetch(url, { ...init, ...(dispatcher ? { dispatcher } : {}) } as RequestInit);

const defaultResolve: HostResolver = async (hostname) =>
  (await dnsLookup(hostname, { all: true })).map((entry) => entry.address);

async function resolvePinned(
  url: string,
  allowPrivateNetwork: boolean,
  resolve: HostResolver = defaultResolve,
): Promise<string[]> {
  const host = new URL(url).hostname;
  if (isIP(host)) {
    if (!allowPrivateNetwork && isPrivateAddress(host)) {
      throw new OutboundRefusedError(
        `${host} is a private address. Allow a private endpoint for this account to use it.`,
      );
    }
    return [host];
  }
  const addresses = await resolve(host);
  if (addresses.length === 0) throw new OutboundRefusedError(`Could not resolve ${host}.`);
  if (!allowPrivateNetwork && addresses.some((address) => isPrivateAddress(address))) {
    throw new OutboundRefusedError(
      `${host} resolves to a private address. Allow a private endpoint for this account to use it.`,
    );
  }
  return addresses;
}

function pinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries = addresses.map((address) => ({ address, family: isIP(address) }));
  return (hostname, options, callback) => {
    const family = options.family;
    const wanted = entries.filter(
      (entry) => !family || family === entry.family || family === `IPv${entry.family}`,
    );
    if (wanted.length === 0) {
      const error = Object.assign(new Error(`No checked address for ${hostname}.`), {
        code: "ENOTFOUND",
      });
      callback(error, "", 0);
    } else if (options.all) {
      callback(null, wanted);
    } else {
      callback(null, wanted[0]!.address, wanted[0]!.family);
    }
  };
}

function closingFailed(): void {}

export async function guardedFetch(
  input: RequestInfo | URL,
  init: RequestInit,
  options: OutboundOptions,
): Promise<Response> {
  let url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const httpsOnly = !options.allowPrivateNetwork && new URL(url).protocol === "https:";
  let method = init.method ?? "GET";
  let body = init.body;
  let headers = new Headers(init.headers);
  const send = options.send ?? defaultSend;
  for (let hop = 0; ; hop++) {
    const addresses = await resolvePinned(url, options.allowPrivateNetwork, options.resolveHost);
    const dispatcher = new Agent({ connect: { lookup: pinnedLookup(addresses) } });
    let response: Response;
    try {
      response = await send(
        url,
        { ...init, method, body, headers, redirect: "manual" },
        dispatcher,
      );
    } finally {
      dispatcher.close().catch(closingFailed);
    }
    if (response.status < 300 || response.status >= 400) return response;
    const location = response.headers.get("location");
    if (!location || hop >= MAX_REDIRECTS) {
      throw new OutboundRefusedError(`The endpoint redirected (HTTP ${response.status}).`);
    }
    const origin = new URL(url).origin;
    url = new URL(location, url).toString();
    if (!options.allowPrivateNetwork) {
      await resolvePinned(url, false, options.resolveHost);
    }
    if (httpsOnly && new URL(url).protocol !== "https:") {
      throw new OutboundRefusedError("The endpoint redirected to an insecure address.");
    }
    if (new URL(url).origin !== origin) {
      for (const name of CREDENTIAL_HEADERS) headers.delete(name);
    }
    if (
      response.status === 303 ||
      (response.status <= 302 && method !== "GET" && method !== "HEAD")
    ) {
      method = "GET";
      body = undefined;
    }
  }
}
