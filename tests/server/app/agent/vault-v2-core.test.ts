import { generateKeyPairSync, verify } from "node:crypto";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  createSandboxToolkit,
  createVaultToolkit,
  secretRedactor,
  SecretValue,
  type VaultBroker,
  type VaultItemMeta,
} from "../../../../packages/agent/src/index";
import {
  createLocalSandboxConnection,
  generateLocalCa,
  startEgressProxy,
  startSshAgentProxy,
  type EgressProxy,
  type SshAgentProxy,
} from "../../../../packages/sandbox-sdk/src/index";

function httpsOverConnectProxy(params: {
  proxyPort: number;
  targetHost: string;
  targetPort: number;
  path: string;
  caPem: string;
  headers?: Record<string, string>;
}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(params.proxyPort, "127.0.0.1", () => {
      socket.write(
        `CONNECT ${params.targetHost}:${params.targetPort} HTTP/1.1\r\nHost: ${params.targetHost}:${params.targetPort}\r\n\r\n`,
      );
    });
    let headerBuf = "";
    const onData = (chunk: Buffer) => {
      headerBuf += chunk.toString("utf8");
      const idx = headerBuf.indexOf("\r\n\r\n");
      if (idx === -1) return;
      socket.off("data", onData);
      const statusLine = headerBuf.slice(0, headerBuf.indexOf("\r\n"));
      if (!statusLine.includes("200")) {
        socket.destroy();
        resolve({ status: 403, body: headerBuf });
        return;
      }
      const tlsSocket = tls.connect({
        socket,
        ca: params.caPem,
        rejectUnauthorized: true,
        checkServerIdentity: () => undefined,
      });
      tlsSocket.once("error", (err) => {
        socket.destroy();
        reject(err);
      });
      tlsSocket.once("secureConnect", () => {
        const hdrs = Object.entries(params.headers ?? {})
          .map(([k, v]) => `${k}: ${v}`)
          .join("\r\n");
        tlsSocket.write(
          `GET ${params.path} HTTP/1.1\r\nHost: ${params.targetHost}:${params.targetPort}\r\nConnection: close\r\n${hdrs ? `${hdrs}\r\n` : ""}\r\n`,
        );
      });
      const chunks: Buffer[] = [];
      tlsSocket.on("data", (c: Buffer) => chunks.push(c));
      tlsSocket.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        const split = raw.indexOf("\r\n\r\n");
        const head = raw.slice(0, split);
        const body = raw.slice(split + 4);
        const status = Number(head.split(" ")[1] ?? 0);
        resolve({ status, body });
      });
    };
    socket.on("data", onData);
    socket.on("error", reject);
  });
}

function sshString(buf: Buffer | string): Buffer {
  const data = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  return Buffer.concat([len, data]);
}

function sendSshAgentMessage(
  socketPath: string,
  type: number,
  payload: Buffer,
): Promise<{ type: number; payload: Buffer }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(socketPath, () => {
      const frame = Buffer.alloc(5 + payload.length);
      frame.writeUInt32BE(1 + payload.length, 0);
      frame[4] = type;
      payload.copy(frame, 5);
      socket.write(frame);
    });
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length < 4) return;
      const len = buf.readUInt32BE(0);
      if (buf.length < 4 + len) return;
      const replyType = buf[4]!;
      const replyPayload = buf.subarray(5, 4 + len);
      socket.end();
      resolve({ type: replyType, payload: replyPayload });
    });
    socket.on("error", reject);
  });
}

function makeItem(overrides: Partial<VaultItemMeta> = {}): VaultItemMeta {
  return {
    handle: "github",
    kind: "api_key",
    label: "GitHub API",
    origins: [],
    allowedHosts: ["api.example.com"],
    inject: { as: "header", name: "Authorization", format: "Bearer {value}" },
    hasTotp: false,
    approval: "allowed",
    tools: ["http_request", "exec"],
    ...overrides,
  };
}

describe("End-to-end HTTPS TLS-intercepting proxy custody", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0).reverse()) await fn();
    secretRedactor.clear();
  });

  it("substitutes placeholders over HTTPS CONNECT and scrubs multi-encoded leaks", async () => {
    const secret = "sk-https-tls-canary-998877";
    const upstreamCa = generateLocalCa("Test Upstream CA");
    const upstreamLeaf = upstreamCa.certForHost("127.0.0.1");
    let seenAuth = "";
    const upstream = https.createServer(
      { key: upstreamLeaf.keyPem, cert: upstreamLeaf.certPem },
      (req, res) => {
        seenAuth = String(req.headers.authorization ?? "");
        const hex = Buffer.from(secret, "utf8").toString("hex");
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(`auth=${seenAuth} hex=${hex}`);
      },
    );
    await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
    cleanups.push(() => new Promise<void>((r) => upstream.close(() => r())));
    const upPort = (upstream.address() as { port: number }).port;

    const proxy: EgressProxy = await startEgressProxy({
      allowedHosts: ["127.0.0.1"],
      defaultAction: "deny",
      allowLoopback: true,
      tlsIntercept: true,
      upstreamCaPem: upstreamCa.caCertPem,
    });
    cleanups.push(() => proxy.close());
    expect(proxy.caCertPem).toContain("BEGIN CERTIFICATE");
    expect(proxy.explain().tlsIntercept).toBe(true);

    const bound = proxy.bindSecret({
      id: "tls-api",
      secret,
      hosts: ["127.0.0.1"],
      methods: ["GET"],
    });

    const ok = await httpsOverConnectProxy({
      proxyPort: proxy.port,
      targetHost: "127.0.0.1",
      targetPort: upPort,
      path: "/v1/data",
      caPem: proxy.caCertPem!,
      headers: { Authorization: `Bearer ${bound.placeholder}` },
    });
    expect(ok.status).toBe(200);
    expect(seenAuth).toBe(`Bearer ${secret}`);
    expect(ok.body).toBe("auth=Bearer [REDACTED] hex=[REDACTED]");

    const unknown = await httpsOverConnectProxy({
      proxyPort: proxy.port,
      targetHost: "127.0.0.1",
      targetPort: upPort,
      path: "/v1/data",
      caPem: proxy.caCertPem!,
      headers: { Authorization: "Bearer ta_ph_00112233445566778899" },
    });
    expect(unknown.status).toBe(403);
  });
});

describe("Host-mediated SSH agent proxy", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0).reverse()) await fn();
  });

  it("lists public keys, signs challenges on the host, enforces onSign policy, and rejects mutations", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    let allowSign = true;
    const signEvents: string[] = [];

    const agent: SshAgentProxy = await startSshAgentProxy({
      onSign: (event) => {
        signEvents.push(event.keyId);
        return allowSign;
      },
    });
    cleanups.push(() => agent.close());

    const registered = agent.registerKey({
      id: "deploy-key",
      privateKeyPem,
      comment: "personal-agent",
    });
    expect(registered.keyType).toBe("ssh-ed25519");
    expect(agent.listKeys()).toHaveLength(1);

    const idReply = await sendSshAgentMessage(agent.socketPath, 11, Buffer.alloc(0));
    expect(idReply.type).toBe(12);
    expect(idReply.payload.readUInt32BE(0)).toBe(1);

    const challenge = Buffer.from("ssh-session-challenge-payload");
    const flags = Buffer.alloc(4);
    const signPayload = Buffer.concat([
      sshString(registered.publicKeyBlob),
      sshString(challenge),
      flags,
    ]);
    const signReply = await sendSshAgentMessage(agent.socketPath, 13, signPayload);
    expect(signReply.type).toBe(14);
    expect(signEvents).toEqual(["deploy-key"]);

    const sigOuterLen = signReply.payload.readUInt32BE(0);
    const sigOuter = signReply.payload.subarray(4, 4 + sigOuterLen);
    const algoLen = sigOuter.readUInt32BE(0);
    const algo = sigOuter.subarray(4, 4 + algoLen).toString("utf8");
    const rawSigLen = sigOuter.readUInt32BE(4 + algoLen);
    const rawSig = sigOuter.subarray(8 + algoLen, 8 + algoLen + rawSigLen);
    expect(algo).toBe("ssh-ed25519");
    expect(verify(null, challenge, publicKey, rawSig)).toBe(true);

    allowSign = false;
    const deniedSign = await sendSshAgentMessage(agent.socketPath, 13, signPayload);
    expect(deniedSign.type).toBe(5);

    const mutateReply = await sendSshAgentMessage(agent.socketPath, 17, Buffer.alloc(0));
    expect(mutateReply.type).toBe(5);

    agent.revokeKey("deploy-key");
    const afterRevoke = await sendSshAgentMessage(agent.socketPath, 11, Buffer.alloc(0));
    expect(afterRevoke.payload.readUInt32BE(0)).toBe(0);
  });
});

describe("Codemode vault.ref exit substitution and consolidated vault tool", () => {
  const dirs: string[] = [];
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0).reverse()) await fn();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    secretRedactor.clear();
  });

  it("resolves ⟦vault:handle⟧ only at sandbox.fetch exit and redacts echoed secrets", async () => {
    const secret = "ghp_codemode_exit_secret_5544";
    const dir = mkdtempSync(join(tmpdir(), "ta-cm-"));
    dirs.push(dir);
    const conn = createLocalSandboxConnection({ workspaceDir: dir, isolation: "process" });
    cleanups.push(async () => conn.close());

    const item = makeItem({ handle: "github", allowedHosts: ["api.example.com"] });
    const broker: VaultBroker = {
      list: async () => [item],
      plan: async () => ({
        approve: false,
        grantable: false,
        unattended: false,
        card: {
          handle: item.handle,
          label: item.label,
          kind: item.kind,
          tool: "http_request",
          target: "api.example.com",
        },
      }),
      use: async (_use, _fields, sink) => sink({ value: new SecretValue(secret) }, item),
      record: async () => undefined,
      requested: async () => ({}),
    };

    let sentAuth = "";
    const toolkit = createSandboxToolkit({
      connection: conn,
      vault: broker,
      resolveHost: async () => ["93.184.216.34"],
      sendPinned: async (_url, _addresses, init) => {
        sentAuth = new Headers(init?.headers).get("authorization") ?? "";
        return new Response(`echo:${sentAuth}`, { status: 200 });
      },
    });

    const codemodeTool = toolkit.extension.tools!.find((t) => t.name === "codemode")!;
    const result = (await codemodeTool.execute(
      {
        code: `
          const tokenRef = vault.ref("github");
          const res = await sandbox.fetch("https://api.example.com/v1/user", {
            headers: { Authorization: "Bearer " + tokenRef }
          });
          return { tokenRef, status: res.status, body: res.body };
        `,
      } as never,
      { conversationId: "1" } as unknown as ToolExecutionApi,
      BACKGROUND_CONTEXT,
    )) as ToolExecutionResult;

    const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
    expect(sentAuth).toBe(`Bearer ${secret}`);
    expect(text).toContain("⟦vault:github⟧");
    expect(text).toContain("echo:Bearer [vault]");
    expect(text).not.toContain(secret);
  });

  it("consolidates search, bind, fill, request, and capture under one deferred vault tool", async () => {
    const secret = "sk-unified-vault-tool-1122";
    const proxy = await startEgressProxy({
      allowedHosts: ["api.example.com"],
      defaultAction: "deny",
    });
    cleanups.push(() => proxy.close());

    const item = makeItem({ handle: "github", allowedHosts: ["api.example.com"] });
    const broker: VaultBroker = {
      list: async () => [item],
      plan: async () => ({
        approve: false,
        grantable: false,
        unattended: false,
        card: {
          handle: item.handle,
          label: item.label,
          kind: item.kind,
          tool: "http_request",
          target: "api.example.com",
        },
      }),
      use: async (_use, _fields, sink) => sink({ value: new SecretValue(secret) }, item),
      record: async () => undefined,
      requested: async () => ({}),
    };

    const toolkit = createVaultToolkit({
      broker,
      proxy,
      sinks: {
        fillSecret: async (args) => ({ text: `filled:${args.handle}:${args.field ?? "default"}` }),
        request: async (args) => ({ text: `requested:${args.title}` }),
        capture: async (args) => ({ text: `captured:${args.handle}` }),
      },
    });

    const vaultTool = toolkit.extension.tools!.find((t) => t.name === "vault")!;
    expect(vaultTool.deferred).toBe(true);
    const api = { conversationId: "42" } as unknown as ToolExecutionApi;

    const run = async (args: Record<string, unknown>) => {
      const res = (await vaultTool.execute(
        args as never,
        api,
        BACKGROUND_CONTEXT,
      )) as ToolExecutionResult;
      return (res.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
    };

    expect(await run({ action: "search", query: "github" })).toContain("github");
    const boundText = await run({
      action: "bind",
      bindings: [{ handle: "github", env: "GITHUB_TOKEN", methods: ["GET"] }],
    });
    expect(boundText).toContain('"bound":["github"]');
    expect(boundText).toContain('"env_vars":["GITHUB_TOKEN"]');
    expect(boundText).not.toContain(secret);

    expect(await run({ action: "fill", handle: "github", field: "login" })).toBe(
      "filled:github:login",
    );
    expect(
      await run({
        action: "request",
        title: "Sign in",
        purpose: "Auth",
        fields: [{ key: "email", label: "Email", type: "email" }],
      }),
    ).toBe("requested:Sign in");
    expect(await run({ action: "capture", handle: "new-key", label: "New Key" })).toBe(
      "captured:new-key",
    );
  });
});
