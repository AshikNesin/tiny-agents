import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import net from "node:net";
import { isIP } from "node:net";
import tls from "node:tls";
import { generateLocalCa, type LocalCa } from "./tls-ca";

export const PROXY_PLACEHOLDER_PREFIX = "ta_ph_";

const PLACEHOLDER_PATTERN = /ta_ph_[0-9a-f]{12,}/g;

export interface ProxySecretBinding {
  id?: string;
  placeholder?: string;
  secret: string;
  hosts: readonly string[];
  methods?: readonly string[];
  pathPrefixes?: readonly string[];
  headerName?: string;
  headerPrefix?: string;
}

export interface BoundSecret {
  id: string;
  placeholder: string;
  hosts: readonly string[];
  methods?: readonly string[];
  pathPrefixes?: readonly string[];
}

export interface EgressProxyOptions {
  allowedHosts?: readonly string[];
  defaultAction?: "allow" | "deny";
  allowLoopback?: boolean;
  listenHost?: string;
  listenPort?: number;
  tlsIntercept?: boolean;
  ca?: LocalCa;
  upstreamCaPem?: string;
}

export interface EgressProxyExplanation {
  url: string;
  defaultAction: "allow" | "deny";
  tlsIntercept: boolean;
  allowedHosts: readonly string[];
  secretBindings: readonly {
    id: string;
    hosts: readonly string[];
    methods?: readonly string[];
    pathPrefixes?: readonly string[];
  }[];
}

export interface EgressProxy {
  readonly url: string;
  readonly port: number;
  readonly caCertPem?: string;
  bindSecret(binding: ProxySecretBinding): BoundSecret;
  revoke(id: string): void;
  explain(): EgressProxyExplanation;
  close(): Promise<void>;
}

interface StoredBinding extends BoundSecret {
  secret: string;
  headerName?: string;
  headerPrefix?: string;
}

function isPrivateIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^::ffff:/, "");
  if (
    normalized === "::1" ||
    normalized === "::" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    /^fe[89ab][0-9a-f]:/.test(normalized) ||
    normalized.startsWith("ff")
  ) {
    return true;
  }
  const parts = normalized.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function parseConnectAuthority(raw: string): { host: string; port: number } | null {
  const match = /^\[([^\]]+)\]:(\d+)$/.exec(raw) ?? /^([^:]+):(\d+)$/.exec(raw);
  if (!match) return null;
  const port = Number(match[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host: match[1]!.toLowerCase(), port };
}

function hostMatches(host: string, patterns: readonly string[]): boolean {
  const lower = host.toLowerCase();
  return patterns.some((pattern) => {
    const p = pattern.toLowerCase();
    if (p.startsWith("*.")) {
      const suffix = p.slice(1);
      return lower.endsWith(suffix) && lower.length > suffix.length;
    }
    return lower === p;
  });
}

async function resolveSafeAddress(host: string, allowLoopback: boolean): Promise<string> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (isIP(bare) !== 0) {
    if (!allowLoopback && isPrivateIp(bare)) {
      throw new Error(`Blocked upstream private IP ${bare}`);
    }
    return bare;
  }
  const records = await lookup(bare, { all: true });
  if (records.length === 0) throw new Error(`Could not resolve host ${bare}`);
  for (const record of records) {
    if (!allowLoopback && isPrivateIp(record.address)) {
      throw new Error(`Blocked upstream private IP ${record.address} for ${bare}`);
    }
  }
  return records[0]!.address;
}

function secretForms(secret: string): string[] {
  if (secret.length < 4) return [];
  const utf8 = Buffer.from(secret, "utf8");
  const forms = new Set<string>([
    secret,
    utf8.toString("base64"),
    utf8.toString("base64").replace(/=+$/, ""),
    utf8.toString("base64url"),
    utf8.toString("hex"),
    encodeURIComponent(secret),
    JSON.stringify(secret).slice(1, -1),
  ]);
  return [...forms].filter((form) => form.length >= 4).sort((a, b) => b.length - a.length);
}

function redactSecrets(buffer: Buffer, secrets: readonly string[]): Buffer {
  if (secrets.length === 0) return buffer;
  let text = buffer.toString("utf8");
  let changed = false;
  for (const secret of secrets) {
    for (const form of secretForms(secret)) {
      if (text.includes(form)) {
        text = text.split(form).join("[REDACTED]");
        changed = true;
      }
    }
  }
  return changed ? Buffer.from(text, "utf8") : buffer;
}

function collectPlaceholderTokens(texts: readonly string[]): Set<string> {
  const found = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(PLACEHOLDER_PATTERN)) found.add(match[0]);
  }
  return found;
}

export async function startEgressProxy(options: EgressProxyOptions = {}): Promise<EgressProxy> {
  const defaultAction = options.defaultAction ?? "deny";
  const baseAllowedHosts = (options.allowedHosts ?? []).map((h) => h.toLowerCase());
  const allowLoopback = options.allowLoopback ?? false;
  const tlsIntercept = options.tlsIntercept ?? false;
  const localCa = tlsIntercept ? (options.ca ?? generateLocalCa()) : undefined;
  const bindings = new Map<string, StoredBinding>();

  const allAllowedHosts = (): string[] => {
    const set = new Set<string>(baseAllowedHosts);
    for (const binding of bindings.values()) {
      for (const host of binding.hosts) set.add(host.toLowerCase());
    }
    return [...set];
  };

  const hostPermitted = (host: string): boolean => {
    const allowed = allAllowedHosts();
    if (allowed.length === 0) return defaultAction === "allow";
    return hostMatches(host, allowed);
  };

  const sendDenied = (res: ServerResponse, status: number, reason: string) => {
    res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
    res.end(reason);
  };

  const forwardRequest = async (
    req: IncomingMessage,
    res: ServerResponse,
    target: URL,
    preResolvedAddress?: string,
  ) => {
    const host = target.hostname.toLowerCase();
    const method = (req.method ?? "GET").toUpperCase();
    if (!hostPermitted(host)) {
      sendDenied(res, 403, `Egress to ${host} is denied by sandbox policy.`);
      return;
    }
    let address: string;
    try {
      address = preResolvedAddress ?? (await resolveSafeAddress(host, allowLoopback));
    } catch (error) {
      sendDenied(res, 403, error instanceof Error ? error.message : String(error));
      return;
    }

    const headers: Record<string, string | string[]> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      const lower = key.toLowerCase();
      if (lower === "proxy-connection" || lower === "proxy-authorization") continue;
      headers[key] = value;
    }

    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const bodyText = body.toString("utf8");
      const requestPath = `${target.pathname}${target.search}`;
      const activeSecrets: string[] = [];

      const headerValues = Object.values(headers).flatMap((v) => (Array.isArray(v) ? v : [v]));
      const seenPlaceholders = collectPlaceholderTokens([requestPath, bodyText, ...headerValues]);
      const knownPlaceholders = new Set([...bindings.values()].map((b) => b.placeholder));
      for (const token of seenPlaceholders) {
        if (!knownPlaceholders.has(token)) {
          sendDenied(
            res,
            403,
            "Unrecognized or revoked secret placeholder cannot be forwarded upstream.",
          );
          return;
        }
      }

      for (const binding of bindings.values()) {
        let sawPlaceholder =
          requestPath.includes(binding.placeholder) || bodyText.includes(binding.placeholder);
        if (!sawPlaceholder) {
          for (const value of Object.values(headers)) {
            const check = (item: string) => item.includes(binding.placeholder);
            if (Array.isArray(value) ? value.some(check) : check(value)) {
              sawPlaceholder = true;
              break;
            }
          }
        }
        if (!sawPlaceholder) continue;
        if (!hostMatches(host, binding.hosts)) {
          sendDenied(res, 403, `Secret ${binding.id} is not allowed for host ${host}.`);
          return;
        }
        if (
          binding.methods?.length &&
          !binding.methods.map((m) => m.toUpperCase()).includes(method)
        ) {
          sendDenied(res, 403, `Secret ${binding.id} is not allowed for HTTP method ${method}.`);
          return;
        }
        if (
          binding.pathPrefixes?.length &&
          !binding.pathPrefixes.some((prefix) => target.pathname.startsWith(prefix))
        ) {
          sendDenied(res, 403, `Secret ${binding.id} is not allowed for path ${target.pathname}.`);
          return;
        }
        activeSecrets.push(binding.secret);
        for (const [key, value] of Object.entries(headers)) {
          headers[key] = Array.isArray(value)
            ? value.map((item) => item.split(binding.placeholder).join(binding.secret))
            : value.split(binding.placeholder).join(binding.secret);
        }
        if (binding.headerName) {
          headers[binding.headerName] = `${binding.headerPrefix ?? ""}${binding.secret}`;
        }
      }

      const onResponse = (upRes: IncomingMessage) => {
        const resChunks: Buffer[] = [];
        upRes.on("data", (chunk: Buffer) => resChunks.push(chunk));
        upRes.on("end", () => {
          const raw = Buffer.concat(resChunks);
          const safe = redactSecrets(raw, activeSecrets);
          const outHeaders: Record<string, string | string[] | undefined> = {};
          for (const [k, v] of Object.entries(upRes.headers)) {
            if (v === undefined) continue;
            outHeaders[k] = Array.isArray(v)
              ? v.map((item) =>
                  redactSecrets(Buffer.from(item, "utf8"), activeSecrets).toString("utf8"),
                )
              : redactSecrets(Buffer.from(v, "utf8"), activeSecrets).toString("utf8");
          }
          delete outHeaders["transfer-encoding"];
          outHeaders["content-length"] = String(safe.length);
          res.writeHead(upRes.statusCode ?? 502, outHeaders);
          res.end(safe);
        });
      };

      const upstream =
        target.protocol === "https:"
          ? https.request(
              {
                host: address,
                port: target.port ? Number(target.port) : 443,
                method,
                path: requestPath,
                headers: { ...headers, host: target.host },
                servername: isIP(host) === 0 ? host : undefined,
                ...(options.upstreamCaPem ? { ca: options.upstreamCaPem } : {}),
              },
              onResponse,
            )
          : http.request(
              {
                host: address,
                port: target.port ? Number(target.port) : 80,
                method,
                path: requestPath,
                headers: { ...headers, host: target.host },
              },
              onResponse,
            );
      upstream.on("error", (error) => {
        sendDenied(res, 502, `Upstream error: ${error.message}`);
      });
      if (body.length > 0) upstream.write(body);
      upstream.end();
    });
  };

  const server = http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const rawUrl = req.url ?? "";
    let target: URL;
    try {
      target = new URL(rawUrl);
    } catch {
      sendDenied(res, 400, "Proxy requires an absolute URL.");
      return;
    }
    if (target.protocol !== "http:") {
      sendDenied(res, 400, `Unsupported proxy protocol: ${target.protocol}`);
      return;
    }
    await forwardRequest(req, res, target);
  });

  server.on("connect", async (req, clientSocket, head) => {
    const parsed = parseConnectAuthority(req.url ?? "");
    if (!parsed) {
      clientSocket.write("HTTP/1.1 400 Bad Request\r\n\r\nInvalid CONNECT target.\n");
      clientSocket.destroy();
      return;
    }
    const { host, port } = parsed;
    if (!hostPermitted(host)) {
      clientSocket.write(`HTTP/1.1 403 Forbidden\r\n\r\nEgress to ${host} is denied.\n`);
      clientSocket.destroy();
      return;
    }
    let address: string;
    try {
      address = await resolveSafeAddress(host, allowLoopback);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      clientSocket.write(`HTTP/1.1 403 Forbidden\r\n\r\n${msg}\n`);
      clientSocket.destroy();
      return;
    }
    if (localCa) {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      const leaf = localCa.certForHost(host);
      const tlsSocket = new tls.TLSSocket(clientSocket, {
        isServer: true,
        key: leaf.keyPem,
        cert: leaf.certPem,
      });
      const innerServer = http.createServer(async (innerReq, innerRes) => {
        const authority = port === 443 ? host : `${host}:${port}`;
        let target: URL;
        try {
          target = new URL(innerReq.url ?? "/", `https://${authority}`);
        } catch {
          sendDenied(innerRes, 400, "Invalid HTTPS request path.");
          return;
        }
        await forwardRequest(innerReq, innerRes, target, address);
      });
      tlsSocket.on("error", () => clientSocket.destroy());
      innerServer.emit("connection", tlsSocket);
      if (head.length > 0) tlsSocket.unshift(head);
      return;
    }
    const upstream = net.connect(port, address, () => {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.on("error", () => {
      clientSocket.write("HTTP/1.1 502 Bad Gateway\r\n\r\n");
      clientSocket.destroy();
    });
    clientSocket.on("error", () => upstream.destroy());
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.listenPort ?? 0, options.listenHost ?? "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const url = `http://${options.listenHost ?? "127.0.0.1"}:${port}`;

  return {
    url,
    port,
    ...(localCa ? { caCertPem: localCa.caCertPem } : {}),
    bindSecret(binding) {
      const id = binding.id ?? `sec_${randomBytes(6).toString("hex")}`;
      const placeholder =
        binding.placeholder ?? `${PROXY_PLACEHOLDER_PREFIX}${randomBytes(12).toString("hex")}`;
      const stored: StoredBinding = {
        id,
        placeholder,
        secret: binding.secret,
        hosts: [...binding.hosts],
        ...(binding.methods ? { methods: [...binding.methods] } : {}),
        ...(binding.pathPrefixes ? { pathPrefixes: [...binding.pathPrefixes] } : {}),
        ...(binding.headerName ? { headerName: binding.headerName } : {}),
        ...(binding.headerPrefix !== undefined ? { headerPrefix: binding.headerPrefix } : {}),
      };
      bindings.set(id, stored);
      return {
        id,
        placeholder,
        hosts: stored.hosts,
        ...(stored.methods ? { methods: stored.methods } : {}),
        ...(stored.pathPrefixes ? { pathPrefixes: stored.pathPrefixes } : {}),
      };
    },
    revoke(id) {
      bindings.delete(id);
    },
    explain() {
      return {
        url,
        defaultAction,
        tlsIntercept,
        allowedHosts: allAllowedHosts(),
        secretBindings: [...bindings.values()].map((b) => ({
          id: b.id,
          hosts: b.hosts,
          ...(b.methods ? { methods: b.methods } : {}),
          ...(b.pathPrefixes ? { pathPrefixes: b.pathPrefixes } : {}),
        })),
      };
    },
    close() {
      return new Promise<void>((resolve) => {
        bindings.clear();
        server.close(() => resolve());
      });
    },
  };
}
