import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import {
  OutboundRefusedError,
  outboundFetch,
  pinnedLookup,
  resolvePublic,
  type HostResolver,
  type PinnedFetch,
} from "@tiny-agents/agent/node";

export { OutboundRefusedError };

export interface OutboundOptions {
  allowPrivateNetwork: boolean;
  timeoutMs?: number;
  maxBytes?: number;
  resolveHost?: HostResolver;
  send?: PinnedFetch;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

export function checkBaseUrl(raw: string, allowPrivateNetwork: boolean): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new OutboundRefusedError("invalid", "The endpoint is not a valid URL.");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && allowPrivateNetwork)) {
    throw new OutboundRefusedError(
      "invalid",
      "The endpoint must use https (http only for a private endpoint you allow).",
    );
  }
  if (url.username || url.password) {
    throw new OutboundRefusedError("invalid", "The endpoint can't carry credentials.");
  }
  if (url.search || url.hash) {
    throw new OutboundRefusedError("invalid", "The endpoint can't carry a query or fragment.");
  }
  return url.toString().replace(/\/+$/, "");
}

export async function guardedGet(
  url: string,
  headers: Record<string, string>,
  options: OutboundOptions,
): Promise<{ status: number; body: string }> {
  checkBaseUrl(new URL(url).origin, options.allowPrivateNetwork);
  const parsed = new URL(url);
  const { addresses } = await withHint(
    resolvePublic(parsed, {
      allowPrivateNetwork: options.allowPrivateNetwork,
      resolveHost: options.resolveHost,
    }),
  );
  const request = parsed.protocol === "https:" ? httpsRequest : httpRequest;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  return new Promise((resolve, reject) => {
    const req = request(
      parsed,
      {
        method: "GET",
        headers: { accept: "application/json", ...headers },
        lookup: pinnedLookup(addresses),
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return reject(
            new OutboundRefusedError("failed", `The endpoint redirected (HTTP ${status}).`),
          );
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy(new OutboundRefusedError("failed", "The endpoint's answer is too large."));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () =>
      req.destroy(new OutboundRefusedError("failed", "The endpoint timed out.")),
    );
    req.on("error", reject);
    req.end();
  });
}

export async function checkResolvesPublic(
  url: string,
  allowPrivateNetwork: boolean,
  resolveHost?: HostResolver,
): Promise<void> {
  if (allowPrivateNetwork) return;
  await withHint(resolvePublic(new URL(url), { allowPrivateNetwork, resolveHost }));
}

const CREDENTIAL_HEADERS = [
  "authorization",
  "proxy-authorization",
  "x-api-key",
  "x-goog-api-key",
  "cf-aig-authorization",
];

const PRIVATE_HINT = "Allow a private endpoint for this account to use it.";

async function withHint<T>(pending: Promise<T>): Promise<T> {
  try {
    return await pending;
  } catch (error) {
    if (error instanceof OutboundRefusedError && error.reason === "private") {
      throw new OutboundRefusedError("private", `${error.message} ${PRIVATE_HINT}`, {
        url: error.url!,
        hop: error.hop,
      });
    }
    throw error;
  }
}

export function guardedFetch(
  input: RequestInfo | URL,
  init: RequestInit,
  options: OutboundOptions,
): Promise<Response> {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  const policy = {
    allowPrivateNetwork: options.allowPrivateNetwork,
    credentialHeaders: CREDENTIAL_HEADERS,
    httpsOnly: !options.allowPrivateNetwork,
    resolveHost: options.resolveHost,
    send: options.send,
  };
  return withHint(
    resolvePublic(url, policy).then(
      async (target) => (await outboundFetch(target, init, policy)) as unknown as Response,
    ),
  );
}
