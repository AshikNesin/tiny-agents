import http from "node:http";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  bindVaultSecretsToProxy,
  createVaultToolkit,
  renderVaultManifest,
  secretRedactor,
  SecretValue,
  VAULT_SECTION_KEY,
  type VaultBroker,
  type VaultItemMeta,
} from "../../../../packages/agent/src/index";
import { createBrowserToolkit } from "../../../../packages/agent/src/toolkits/browser";
import type { BrowserSession, SecretFill } from "@tiny-agents/sandbox/browser";
import { startEgressProxy, type EgressProxy } from "../../../../packages/sandbox-sdk/src/index";

function proxyRequest(
  proxyPort: number,
  targetUrl: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: proxyPort,
        method: options.method ?? "GET",
        path: targetUrl,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
            headers: res.headers,
          }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

function makeItem(overrides: Partial<VaultItemMeta> = {}): VaultItemMeta {
  return {
    handle: "github",
    kind: "api_key",
    label: "GitHub API",
    origins: [],
    allowedHosts: ["api.github.com"],
    inject: { as: "header", name: "Authorization", format: "Bearer {value}" },
    hasTotp: false,
    approval: "per_conversation",
    tools: ["http_request"],
    ...overrides,
  };
}

describe("Vault v2: ambient manifest and searchable vault_list", () => {
  it("renders a compact ambient manifest and truncates past 25 items", () => {
    expect(renderVaultManifest([])).toBeUndefined();
    const items: VaultItemMeta[] = [
      makeItem({ handle: "gh", label: "GitHub", whenToUse: "repo queries" }),
      makeItem({
        handle: "gmail",
        kind: "login",
        label: "Gmail",
        username: "me@example.com",
        origins: ["https://accounts.google.com"],
        allowedHosts: [],
        hasTotp: true,
      }),
      makeItem({
        handle: "amex",
        kind: "card",
        label: "Amex",
        origins: ["https://shop.example"],
        allowedHosts: [],
        card: { brand: "Amex", last4: "4242", expiry: "12/29" },
        approval: "every_use",
      }),
    ];
    const manifest = renderVaultManifest(items)!;
    expect(manifest).toContain("- gh (api_key; → api.github.com; ro-auto): GitHub — repo queries");
    expect(manifest).toContain(
      "- gmail (login; → https://accounts.google.com; user:me@example.com; totp): Gmail",
    );
    expect(manifest).toContain("- amex (card; → https://shop.example; Amex ••4242; ask): Amex");

    const many = Array.from({ length: 30 }, (_, i) =>
      makeItem({ handle: `item-${i}`, label: `Item ${i}` }),
    );
    const truncated = renderVaultManifest(many)!;
    expect(truncated).toContain("(+5 more; call vault_list with query, tool or origin to search)");
  });

  it("attaches the vault_manifest prompt section and supports query filtering in vault_list", async () => {
    const items = [
      makeItem({ handle: "github", label: "GitHub API", allowedHosts: ["api.github.com"] }),
      makeItem({ handle: "stripe", label: "Stripe Billing", allowedHosts: ["api.stripe.com"] }),
    ];
    const broker: VaultBroker = {
      list: async () => items,
      plan: async () => ({ refused: "unknown_handle", message: "none" }),
      use: async () => {
        throw new Error("unused");
      },
      record: async () => undefined,
      requested: async () => ({}),
    };
    const toolkit = createVaultToolkit({ broker });
    const manifestSection = toolkit.extension.sections?.find((s) => s.key === VAULT_SECTION_KEY);
    expect(manifestSection).toBeDefined();
    const rendered = await manifestSection!.render(
      { conversationId: "1" } as never,
      BACKGROUND_CONTEXT,
    );
    expect(rendered).toContain("github");
    expect(rendered).toContain("stripe");

    const listTool = toolkit.extension.tools!.find((t) => t.name === "vault_list")!;
    const res = (await listTool.execute(
      { query: "billing" } as never,
      { conversationId: "1" } as unknown as ToolExecutionApi,
      BACKGROUND_CONTEXT,
    )) as ToolExecutionResult;
    const text = (res.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
    expect(text).toContain("stripe");
    expect(text).not.toContain("github");
  });
});

describe("Vault v2: hardened egress proxy and bindVaultSecretsToProxy", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const fn of cleanups.splice(0).reverse()) await fn();
    secretRedactor.clear();
  });

  it("fails closed on unrecognized or revoked placeholders and scrubs multi-encoded leaks", async () => {
    const secret = "sk-vault-v2-canary-987654";
    const upstream = http.createServer((req, res) => {
      const b64 = Buffer.from(secret, "utf8").toString("base64");
      const hex = Buffer.from(secret, "utf8").toString("hex");
      const auth = String(req.headers.authorization ?? "");
      res.writeHead(200, {
        "content-type": "text/plain",
        "x-echo-hex": hex,
      });
      res.end(`raw=${auth} b64=${b64} hex=${hex}`);
    });
    await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
    cleanups.push(() => new Promise<void>((r) => upstream.close(() => r())));
    const upPort = (upstream.address() as { port: number }).port;

    const proxy: EgressProxy = await startEgressProxy({
      allowedHosts: ["127.0.0.1"],
      defaultAction: "deny",
      allowLoopback: true,
    });
    cleanups.push(() => proxy.close());

    const unknownRes = await proxyRequest(proxy.port, `http://127.0.0.1:${upPort}/test`, {
      headers: { Authorization: "Bearer ta_ph_deadbeef1234567890" },
    });
    expect(unknownRes.status).toBe(403);
    expect(unknownRes.body).toMatch(/Unrecognized or revoked/i);

    const item = makeItem({
      handle: "local-api",
      allowedHosts: ["127.0.0.1"],
    });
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
          target: "127.0.0.1",
        },
      }),
      use: async (_use, _fields, sink) => sink({ value: new SecretValue(secret) }, item),
      record: async () => undefined,
      requested: async () => ({}),
    };

    const session = await bindVaultSecretsToProxy({
      broker,
      proxy,
      conversation: 1,
      bindings: [{ handle: "local-api", env: "API_KEY", methods: ["GET"] }],
      readOnly: true,
    });
    expect(session.env.API_KEY).toMatch(/^ta_ph_/);
    expect(session.env.API_KEY).not.toContain(secret);
    expect(session.env.HTTP_PROXY).toBe(proxy.url);

    const ok = await proxyRequest(proxy.port, `http://127.0.0.1:${upPort}/test`, {
      headers: { Authorization: `Bearer ${session.env.API_KEY}` },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toBe("raw=Bearer [REDACTED] b64=[REDACTED] hex=[REDACTED]");
    expect(ok.headers["x-echo-hex"]).toBe("[REDACTED]");

    session.revokeAll();
    const revoked = await proxyRequest(proxy.port, `http://127.0.0.1:${upPort}/test`, {
      headers: { Authorization: `Bearer ${session.env.API_KEY}` },
    });
    expect(revoked.status).toBe(403);
  });

  it("scrubs hex-encoded secrets in secretRedactor", () => {
    const secret = "my-hex-secret-42";
    secretRedactor.register(secret);
    const hex = Buffer.from(secret, "utf8").toString("hex");
    expect(secretRedactor.scrub(`leaked:${hex}`)).toBe("leaked:[vault]");
  });
});

describe("Vault v2: atomic browser_fill_secret login + TOTP", () => {
  it("fills username, password, and TOTP in one atomic CDP call when field is login", async () => {
    const fills: SecretFill[] = [];
    const session: BrowserSession = {
      origin: async () => "https://github.com",
      fillSecret: async (fill: SecretFill) => {
        fills.push(fill);
        return { filled: fill.fields.map((f: { key: string }) => f.key) };
      },
      settle: async () => undefined,
    } as unknown as BrowserSession;
    const item = makeItem({
      handle: "github",
      kind: "login",
      label: "GitHub",
      username: "octocat",
      origins: ["https://github.com"],
      allowedHosts: [],
      hasTotp: true,
      tools: ["browser_fill_secret", "browser_enter_code"],
    });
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
          tool: "browser_fill_secret",
          target: "https://github.com",
        },
      }),
      use: async (_use, fields, sink) => {
        const wanted = typeof fields === "function" ? fields(item) : fields;
        const map = {
          username: new SecretValue("octocat"),
          password: new SecretValue("super-secret-pw"),
          totp: new SecretValue("123456"),
        };
        return sink(Object.fromEntries(wanted.map((f) => [f, map[f as keyof typeof map]])), item);
      },
      record: async () => undefined,
      requested: async () => ({}),
    };
    const browser = createBrowserToolkit({
      vault: broker,
      sessions: {
        actionTurn: async () => ({ session, settle: async () => undefined }),
        peek: async () => ({ session }),
      } as never,
    });
    const fillTool = browser.extension.tools!.find((t) => t.name === "browser_fill_secret")!;
    const result = (await fillTool.execute(
      { handle: "github", field: "login", include_totp: true } as never,
      {
        conversationId: "1",
        memo: async () => undefined,
        snapshot: async () => undefined,
      } as unknown as ToolExecutionApi,
      BACKGROUND_CONTEXT,
    )) as ToolExecutionResult;
    const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
    expect(text).toContain('"filled":["username","password","code"]');
    expect(fills).toHaveLength(1);
    expect(fills[0]!.fields.map((f: { autocomplete: string }) => f.autocomplete)).toEqual([
      "username",
      "current-password",
      "one-time-code",
    ]);
  });
});
