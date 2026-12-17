import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { afterEach, describe, expect, it } from "vite-plus/test";
import {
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

describe("Vault v2: secretRedactor", () => {
  afterEach(() => {
    secretRedactor.clear();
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

describe("Vault v2: one cataloged vault tool", () => {
  afterEach(() => {
    secretRedactor.clear();
  });

  it("consolidates search, fill, request, and capture under one cataloged vault tool", async () => {
    const secret = "sk-unified-vault-tool-1122";
    const item = makeItem({
      handle: "github",
      allowedHosts: ["api.example.com"],
      approval: "allowed",
      tools: ["http_request", "exec"],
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
          target: "api.example.com",
        },
      }),
      use: async (_use, _fields, sink) => sink({ value: new SecretValue(secret) }, item),
      record: async () => undefined,
      requested: async () => ({}),
    };

    const toolkit = createVaultToolkit({
      broker,
      sinks: {
        fillSecret: async (args) => ({ text: `filled:${args.handle}:${args.field ?? "default"}` }),
        request: async (args) => ({ text: `requested:${args.title}` }),
        capture: async (args) => ({ text: `captured:${args.handle}` }),
      },
    });

    const vaultTool = toolkit.extension.tools!.find((t) => t.name === "vault")!;
    expect(toolkit.cataloged).toBe(true);
    expect(JSON.stringify(vaultTool.parameters)).not.toContain('"bind"');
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
