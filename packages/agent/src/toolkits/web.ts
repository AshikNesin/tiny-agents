import { Type } from "typebox";
import {
  OutboundRefusedError,
  outboundFetch,
  resolvePublic,
  type CheckedTarget,
  type HopResponse,
  type HostResolver,
  type PinnedFetch,
} from "../node/outbound";
import type { ToolExecutionResult } from "@earendil-works/pi-durable";
import type { Capability } from "../capabilities";
import { defineToolkit, tool } from "../toolkit";
import { VAULT_RULE, type VaultBroker } from "../vault";
import { checkPublicUrl } from "@tiny-agents/sandbox";
import { safeMessage, vaultUseFromSink, vaultGatePlan } from "./vault";
import { fail } from "./result";
import { errorText, truncated } from "../tool-text";

export interface WebToolkitOptions {
  apiKey?: string;
  fetch?: typeof fetch;
  searchBase?: string;
  fetchBase?: string;
  vault?: VaultBroker;
  resolveHost?: HostResolver;
  sendPinned?: PinnedFetch;
}

const MAX_PAGE_CHARS = 20_000;
const SEARCH_TIMEOUT_MS = 30_000;
const FETCH_TIMEOUT_MS = 150_000;

type WebSource = { url: string; title: string };

const MAX_HTTP_BYTES = 1_000_000;
const HTTP_TIMEOUT_MS = 30_000;
const RESERVED_HEADERS = new Set([
  "authorization",
  "cookie",
  "host",
  "proxy-authorization",
  "x-api-key",
  "content-length",
]);

type TinyFishError = { code?: string; message?: string };

function describeFailure(response: Response, json: unknown): string {
  const error =
    json && typeof json === "object" && "error" in json
      ? (json as { error?: TinyFishError | string }).error
      : undefined;
  if (error && typeof error === "object" && error.message) {
    const code = error.code ? ` (${error.code})` : "";
    return `TinyFish ${response.status}${code}: ${error.message}`;
  }
  if (typeof error === "string" && error) return `TinyFish ${response.status}: ${error}`;
  return `TinyFish ${response.status}: ${response.statusText || "request failed"}`;
}

export function createWebToolkit(options: WebToolkitOptions): Capability {
  const doFetch = options.fetch ?? fetch;
  const searchBase = (options.searchBase || "https://api.search.tinyfish.ai").replace(/\/+$/, "");
  const fetchBase = (options.fetchBase || "https://api.fetch.tinyfish.ai").replace(/\/+$/, "");
  const apiKey = options.apiKey?.trim() || undefined;
  const configured = Boolean(apiKey);

  async function tinyfish(url: string, init: { method: string; body?: string; timeoutMs: number }) {
    const response = await doFetch(url, {
      method: init.method,
      headers: {
        ...(apiKey ? { "X-API-Key": apiKey } : {}),
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body,
      signal: AbortSignal.timeout(init.timeoutMs),
    });
    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      if (!response.ok) throw new Error(describeFailure(response, undefined), { cause: error });
      throw new Error(
        `TinyFish ${response.status}: the response was not JSON (${errorText(error)})`,
        { cause: error },
      );
    }
    if (!response.ok) throw new Error(describeFailure(response, json));
    if (!json || typeof json !== "object")
      throw new Error(`TinyFish ${response.status}: empty response`);
    return json;
  }

  const notConfigured = () =>
    fail("Web tools are not configured: add a TinyFish API key in Settings → Features.");

  const webSearch = tool({
    name: "web_search",
    label: "Searched the web",
    askLabel: "search the web",
    summary: "Search the web",
    policy: { readOnly: true },
    description:
      "Search the web. Returns the top results with title, URL and a snippet. Use web_fetch to read a result.",
    parameters: Type.Object({
      query: Type.String({ minLength: 1, maxLength: 2000 }),
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
    }),
    replay: "safe",
    execute: async (args) => {
      if (!configured) return notConfigured();
      try {
        const endpoint = new URL(searchBase);
        endpoint.searchParams.set("query", args.query);
        const result = (await tinyfish(endpoint.toString(), {
          method: "GET",
          timeoutMs: SEARCH_TIMEOUT_MS,
        })) as { results?: { url?: string; title?: string; snippet?: string }[] };
        const items = (result.results ?? []).filter((item) => item.url).slice(0, args.limit ?? 5);
        if (items.length === 0) return { output: [{ type: "text", text: "No results." }] };
        const sources: WebSource[] = items.map((item) => ({
          url: item.url!,
          title: item.title || item.url!,
        }));
        const text = items
          .map((item, i) =>
            `${i + 1}. ${item.title ?? item.url}\n${item.url}\n${item.snippet ?? ""}`.trim(),
          )
          .join("\n\n");
        return { output: [{ type: "text", text }], details: { sources } };
      } catch (error) {
        return fail(`Search failed: ${errorText(error)}`);
      }
    },
  });

  const webFetch = tool({
    name: "web_fetch",
    label: "Read page",
    askLabel: "read a page",
    summary: "Read a URL as markdown",
    policy: { readOnly: true },
    description: "Read a public web page as markdown.",
    parameters: Type.Object({ url: Type.String({ minLength: 1 }) }),
    replay: "safe",
    execute: async (args) => {
      if (!configured) return notConfigured();
      let url: URL;
      try {
        url = checkPublicUrl(args.url);
      } catch (error) {
        return fail((error as Error).message);
      }
      try {
        const result = (await tinyfish(fetchBase, {
          method: "POST",
          body: JSON.stringify({ urls: [url.href], format: "markdown", ttl: 0 }),
          timeoutMs: FETCH_TIMEOUT_MS,
        })) as {
          results?: {
            url?: string;
            final_url?: string;
            title?: string | null;
            text?: string | null;
          }[];
          errors?: { url?: string; error?: string; status?: number }[];
        };
        const page = result.results?.find((item) => item.text) ?? result.results?.[0];
        const text = typeof page?.text === "string" ? page.text : "";
        if (!text.trim()) {
          const failure = result.errors?.[0];
          const why = failure?.error
            ? `${failure.error}${failure.status ? ` (${failure.status})` : ""}`
            : "no page text";
          return fail(`Fetch failed: ${why}`);
        }
        const clipped = truncated(text, MAX_PAGE_CHARS);
        const pageUrl = page?.final_url || url.href;
        const title = page?.title?.trim() || pageUrl;
        return {
          output: [{ type: "text", text: clipped }],
          details: { sources: [{ url: pageUrl, title }] },
        };
      } catch (error) {
        return fail(`Fetch failed: ${errorText(error)}`);
      }
    },
  });

  const outbound = { resolveHost: options.resolveHost, send: options.sendPinned };
  async function publicTarget(raw: string): Promise<CheckedTarget> {
    const url = checkPublicUrl(raw);
    return resolvePublic(url, { ...outbound, allowPrivateNetwork: false });
  }

  const broker = options.vault;

  function vaultSchemeProblem(url: URL): string | undefined {
    if (url.protocol !== "http:") return undefined;
    return `Vault credentials can't be sent over plain http: ${url.host} is not an https URL.`;
  }

  function refusalText(error: OutboundRefusedError): string {
    if (error.reason === "insecure-redirect" && error.url) {
      return vaultSchemeProblem(error.url) ?? error.message;
    }
    if (error.reason === "too-many-redirects") return "Too many redirects.";
    const text =
      error.reason === "private"
        ? "Private and local addresses can't be requested."
        : error.message;
    return error.hop > 0 ? `Blocked redirect: ${text}` : text;
  }

  const httpRequest = broker
    ? tool({
        name: "http_request",
        intent: true,
        label: "Called an API",
        askLabel: "call an API",
        summary: "Make an HTTP request, optionally with a vault API key",
        vault: true,
        description:
          "Make an HTTP request from the server to a public API and read the response. " +
          "To authenticate, pass `auth` with a vault handle (see vault_list): the server adds the " +
          "key as a header, only for the hosts its item allows, and you never see it. " +
          "Use web_fetch to read pages. " +
          VAULT_RULE,
        parameters: Type.Object({
          url: Type.String({ minLength: 8, maxLength: 2000 }),
          method: Type.Optional(
            Type.Union(
              ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].map((m) => Type.Literal(m)),
            ),
          ),
          headers: Type.Optional(
            Type.Record(Type.String({ maxLength: 100 }), Type.String({ maxLength: 2000 })),
          ),
          body: Type.Optional(Type.String({ maxLength: 100_000 })),
          auth: Type.Optional(
            Type.String({ minLength: 1, maxLength: 64, description: "Vault handle" }),
          ),
        }),
        replay: "unsafe",
        gate: vaultGatePlan(
          broker,
          true,
          async (args: { url: string; method?: string; auth?: string }) => {
            if (!args.auth) return undefined;
            let host: string;
            try {
              host = new URL(args.url).host;
            } catch {
              return { refuse: `Not a valid URL: ${args.url}` };
            }
            const method = (args.method ?? "GET").toUpperCase();
            const readOnly = method === "GET" || method === "HEAD";
            return {
              handle: args.auth,
              tool: "http_request",
              targetKind: "host",
              target: host,
              readOnly,
            };
          },
        ),
        execute: async (args, api, context) => {
          let target: CheckedTarget;
          try {
            target = await publicTarget(args.url);
          } catch (error) {
            return fail(
              error instanceof OutboundRefusedError ? refusalText(error) : (error as Error).message,
            );
          }
          const { url } = target;
          const headers: Record<string, string> = {};
          for (const [name, value] of Object.entries(args.headers ?? {})) {
            if (RESERVED_HEADERS.has(name.toLowerCase())) {
              return fail(`The ${name} header can't be set; pass a vault handle as auth instead.`);
            }
            headers[name] = value;
          }
          if (args.auth) {
            const schemeProblem = vaultSchemeProblem(url);
            if (schemeProblem) return fail(schemeProblem);
          }
          const send = (auth?: { name: string; value: string }) =>
            requestFollowingRedirects(target, args.method ?? "GET", headers, args.body, auth);
          try {
            const method = (args.method ?? "GET").toUpperCase();
            const readOnly = method === "GET" || method === "HEAD";
            const response = args.auth
              ? await vaultUseFromSink(
                  broker,
                  api,
                  context,
                  {
                    handle: args.auth,
                    tool: "http_request",
                    targetKind: "host",
                    target: url.host,
                    readOnly,
                  },
                  ["value"],
                  async (values, item) => {
                    const inject = item.inject ?? {
                      as: "header" as const,
                      name: "Authorization",
                      format: "Bearer {value}",
                    };
                    const value = values.value?.reveal() ?? "";
                    return send({
                      name: inject.name,
                      value: inject.format.includes("{value}")
                        ? inject.format.split("{value}").join(value)
                        : value,
                    });
                  },
                )
              : await send();
            return response;
          } catch (error) {
            if (error instanceof Error && error.name === "HttpRequestError") {
              return fail(error.message);
            }
            return fail(args.auth ? safeMessage(error) : `Request failed: ${errorText(error)}`);
          }
        },
      })
    : undefined;

  async function requestFollowingRedirects(
    start: CheckedTarget,
    method: string,
    headers: Record<string, string>,
    body: string | undefined,
    auth?: { name: string; value: string },
  ): Promise<ToolExecutionResult> {
    let response: HopResponse;
    try {
      response = await outboundFetch(
        start,
        {
          method,
          headers: { ...headers, ...(auth ? { [auth.name]: auth.value } : {}) },
          body,
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
        },
        {
          ...outbound,
          allowPrivateNetwork: false,
          credentialHeaders: auth ? [auth.name] : [],
          httpsOnly: auth !== undefined,
        },
      );
    } catch (error) {
      if (error instanceof OutboundRefusedError) throw httpError(refusalText(error));
      throw error;
    }
    const url = response.url ? new URL(response.url) : start.url;
    const text = await readCapped(response);
    const type = response.headers.get("content-type") ?? "";
    const clipped = truncated(text, MAX_PAGE_CHARS);
    return {
      output: [
        {
          type: "text",
          text: `HTTP ${response.status} ${response.statusText}\n${type ? `content-type: ${type}\n` : ""}\n${clipped}`,
        },
      ],
      ...(response.ok ? {} : { isError: true }),
      details: { status: response.status, url: url.href },
    };
  }

  return defineToolkit({
    id: "web",
    cataloged: true,
    name: "Web",
    description: "Search and read web pages",
    tools: [webSearch, webFetch, httpRequest],
    offered: (name) => configured || name === "http_request",
    ...(configured
      ? {}
      : { setupHint: "Add a TinyFish API key in Settings → Features to enable web search." }),
  });
}

function httpError(message: string): Error {
  const error = new Error(message);
  error.name = "HttpRequestError";
  return error;
}

function doneWithStream(what: string, url?: URL) {
  return (error: unknown): void => {
    console.debug(
      `http_request: releasing the ${what}${url ? ` for ${url.host}` : ""} failed after it was no longer needed: ${errorText(error)}`,
    );
  };
}

async function readCapped(response: HopResponse): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    size += value.byteLength;
    if (size >= MAX_HTTP_BYTES) {
      await reader.cancel().catch(doneWithStream("capped response body"));
      break;
    }
  }
  return Buffer.concat(chunks).subarray(0, MAX_HTTP_BYTES).toString("utf8");
}
