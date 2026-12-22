import type { Context as PiContext, JsonObject } from "@earendil-works/pi-ai";
import { until } from "../../fixtures/until";
import { loaded } from "../../fixtures/loaded-tools";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { secretRedactor } from "../../../../packages/agent/src/redact";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import {
  closeAllBrowserSessions,
  conversationBrowserTarget,
  createBrowserSessions,
  createBrowserToolkit,
  type BrowserSession,
} from "../../../../packages/agent/src/toolkits/browser";
import {
  OriginMismatchError,
  type SecretCapture,
  type SecretFill,
} from "../../../../packages/browser-sdk/src/fill";
import type { ChatEvent, ChatState, ChatToolCall } from "../../../../packages/agent/src/types";
import {
  SecretValue,
  VaultError,
  type VaultBroker,
  type VaultItemMeta,
  type VaultSaveInput,
  type VaultUse,
} from "../../../../packages/agent/src/vault";
import { WaitTracker } from "../../../../packages/agent/src/waiting";

const CANARY = "canary-gh-Lr8x";

function fakePage(start: string) {
  const state = {
    origin: start,
    movesTo: undefined as string | undefined,
    framed: {} as Record<string, string>,
    fills: [] as { origin: string; values: Record<string, string> }[],
    captured: [] as SecretCapture[],
    capturedSecret: "sk-live-secret-canary-9876543210",
    revealed: false,
  };
  const session: BrowserSession = {
    url: () => `${state.origin}/`,
    origin: async () => state.origin,
    refOrigin: async (ref: string) => state.framed[ref] ?? state.origin,
    fillSecret: async (fill: SecretFill) => {
      if (state.movesTo) state.origin = state.movesTo;
      if (fill.origin !== state.origin) throw new OriginMismatchError(state.origin);
      state.fills.push({
        origin: fill.origin,
        values: Object.fromEntries(fill.fields.map((f) => [f.key, f.value.reveal()])),
      });
      return { filled: fill.fields.map((f) => f.key) };
    },
    captureSecret: async (capture: SecretCapture) => {
      state.captured.push(capture);
      if (state.movesTo) state.origin = state.movesTo;
      if (capture.origin !== state.origin) throw new OriginMismatchError(state.origin);
      state.revealed = true;
      return { value: new SecretValue(state.capturedSecret), origin: state.origin };
    },
    navigate: async (url) => ({ url, status: 200 }),
    snapshot: async () =>
      state.revealed
        ? `code: ${state.capturedSecret}`
        : `textbox "Password": ${state.fills.at(-1)?.values.password ?? ""}`,
    click: async () => ({ url: state.origin }),
    locate: async () => ({ url: state.origin }),
    type: async () => ({ url: state.origin }),
    press: async () => {},
    scroll: async () => {},
    screenshot: async () => ({ data: "" }),
    close: async () => {},
  };
  return { session, state };
}

function loginBroker(options: { totp?: boolean } = {}): VaultBroker & {
  uses: VaultUse[];
  saved: {
    handle: string;
    label: string;
    kind: string;
    origin: string;
    value: string;
    allowedHosts: string[];
    username?: string;
    inject?: VaultSaveInput["inject"];
  }[];
} {
  const item: VaultItemMeta = {
    handle: "github",
    kind: "login",
    label: "GitHub",
    username: "ana",
    origins: ["https://github.com"],
    allowedHosts: [],
    hasTotp: options.totp === true,
    approval: "allowed",
    tools: ["browser_fill_secret", "browser_enter_code"],
  };
  const uses: VaultUse[] = [];
  const saved: {
    handle: string;
    label: string;
    kind: string;
    origin: string;
    value: string;
    allowedHosts: string[];
    username?: string;
    inject?: VaultSaveInput["inject"];
  }[] = [];
  const plan = async (use: VaultUse) =>
    item.origins.includes(use.target)
      ? {
          approve: false,
          grantable: true,
          unattended: false,
          card: {
            handle: "github",
            label: "GitHub",
            kind: "login" as const,
            tool: use.tool,
            target: use.target,
          },
        }
      : {
          refused: "refused_origin" as const,
          message: `Only fills on https://github.com, not ${use.target}.`,
        };
  return {
    uses,
    saved,
    list: async () => [item],
    plan,
    async use(use, fields, sink) {
      const decided = await plan(use);
      if (decided.refused) throw new VaultError(decided.refused, decided.message);
      uses.push(use);
      const wanted = typeof fields === "function" ? fields(item) : fields;
      const value = new SecretValue(CANARY);
      secretRedactor.register(value);
      return sink(Object.fromEntries(wanted.map((f) => [f, value])), item);
    },
    record: async () => {},
    requested: async () => ({ savedHandle: "github" }),
    save: async (input: VaultSaveInput) => {
      const allowedHosts = input.allowedHosts ?? [];
      saved.push({
        handle: input.handle,
        label: input.label,
        kind: input.kind,
        origin: input.origin,
        value: input.value.reveal(),
        allowedHosts,
        username: input.username,
        inject: input.inject,
      });
      return {
        handle: input.handle,
        label: input.label,
        kind: input.kind,
        origin: input.origin,
        allowedHosts,
      };
    },
  };
}

function script(steps: [string, JsonObject][]) {
  return (context: PiContext) => {
    const done = context.messages.filter((m) => m.role === "toolResult").length;
    if (done < steps.length) {
      const [tool, args] = steps[done];
      return {
        ...fauxAssistantMessage([fauxToolCall(tool, args)]),
        stopReason: "toolUse" as const,
      };
    }
    const texts = context.messages
      .filter((m) => m.role === "toolResult")
      .map((m) =>
        Array.isArray(m.content)
          ? m.content.map((b) => (b.type === "text" ? b.text : "")).join("")
          : "",
      );
    return fauxAssistantMessage([fauxText(`RESULT:${texts.join(" | ")}`)]);
  };
}

function reduce(events: ChatEvent[]): ChatState | undefined {
  let state: ChatState | undefined;
  for (const event of events) {
    if (event.type === "snapshot") state = structuredClone(event.state);
    else if (state && event.type === "upsert") {
      const i = state.messages.findIndex((m) => m.id === event.message.id);
      if (i >= 0) state.messages[i] = event.message;
      else state.messages.push(event.message);
    } else if (state && event.type === "busy") state.busy = event.busy;
  }
  return state;
}

const lastCall = (events: ChatEvent[], name: string): ChatToolCall | undefined =>
  reduce(events)
    ?.messages.flatMap((m) => m.toolCalls ?? [])
    .findLast((call) => call.name === name);

const result = (events: ChatEvent[]) =>
  reduce(events)
    ?.messages.find((m) => m.text.startsWith("RESULT:"))
    ?.text.slice(7);

const runtimes: AgentRuntime[] = [];
afterEach(async () => {
  await Promise.allSettled(runtimes.splice(0).map((runtime) => runtime.close()));
  await closeAllBrowserSessions();
  secretRedactor.clear();
});

async function open(
  page: ReturnType<typeof fakePage>,
  steps: [string, JsonObject][],
  options: { unattended?: boolean; totp?: boolean; allow?: string[] } = {},
) {
  const tracker = new WaitTracker();
  const broker = loginBroker({ totp: options.totp });
  const sessions = createBrowserSessions({ transport: async () => page.session });
  const browser = createBrowserToolkit({ sessions, vault: broker, ownerWaits: tracker });
  const runtime = await openTestRuntime({
    storePath: ":memory:",
    capabilities: [loaded(browser)],
    approvalTracker: tracker,
    respondWith: script(steps),
  });
  runtimes.push(runtime);
  const ref = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "",
    capabilities: {
      enabled: ["browser"],
      permissions: {
        browser_fill_secret: "allow",
        browser_snapshot: "allow",
        ...Object.fromEntries((options.allow ?? []).map((name) => [name, "allow"])),
      },
      ...(options.unattended ? { unattended: true } : {}),
    },
  });
  await sessions.acquire(conversationBrowserTarget(Number(ref)));
  const events: ChatEvent[] = [];
  await runtime.watchChat(ref, (batch) => {
    events.push(...batch);
  });
  return { runtime, ref, events, broker };
}

describe("browser_fill_secret", () => {
  it("fills on the item's origin and keeps the value out of every result", async () => {
    const page = fakePage("https://github.com");
    const { runtime, ref, events, broker } = await open(
      page,
      [
        ["browser_fill_secret", { handle: "github" }],
        ["browser_run", { code: "return await page.snapshot();" }],
      ],
      { allow: ["browser_run"] },
    );
    await runtime.submit(ref, { requestId: "r1", text: "sign in" });
    const text = await until(() => result(events), "result");
    expect(page.state.fills).toEqual([
      { origin: "https://github.com", values: { password: CANARY } },
    ]);
    expect(broker.uses[0]).toMatchObject({
      target: "https://github.com",
      tool: "browser_fill_secret",
    });
    expect(text).toContain('"filled":["password"]');
    expect(text).toContain("[vault]");
    expect(JSON.stringify(reduce(events))).not.toContain(CANARY);
  }, 20_000);

  it("leaves what the fill changed out of the next action's page changes", async () => {
    const page = fakePage("https://github.com");
    const { runtime, ref, events } = await open(
      page,
      [
        ["browser_run", { code: "return await page.snapshot();" }],
        ["browser_fill_secret", { handle: "github" }],
        ["browser_run", { code: 'await page.ref("e1").click();' }],
      ],
      { allow: ["browser_run"] },
    );
    await runtime.submit(ref, { requestId: "r1", text: "sign in" });
    const text = await until(() => result(events), "result");
    expect(text.split(" | ")[2]).toBe("Script returned: done\nNo change on the page.");
  }, 20_000);

  it("fills nothing when the page moves as the fill starts, and says where it went", async () => {
    const page = fakePage("https://github.com");
    page.state.movesTo = "https://github.com.evil.example";
    const { runtime, ref, events } = await open(page, [
      ["browser_fill_secret", { handle: "github" }],
    ]);
    await runtime.submit(ref, { requestId: "r1", text: "sign in" });
    expect(await until(() => result(events), "result")).toBe(
      "The page is now on https://github.com.evil.example, not the origin this call was approved for. Nothing was filled.",
    );
    expect(page.state.fills).toEqual([]);
    expect(JSON.stringify(reduce(events))).not.toContain(CANARY);
  }, 20_000);

  it("refuses another origin without resolving anything", async () => {
    const page = fakePage("https://github.com.evil.example");
    const { runtime, ref, events, broker } = await open(page, [
      ["browser_fill_secret", { handle: "github" }],
    ]);
    await runtime.submit(ref, { requestId: "r1", text: "sign in" });
    expect(await until(() => result(events), "result")).toContain(
      "Only fills on https://github.com",
    );
    expect(page.state.fills).toEqual([]);
    expect(broker.uses).toEqual([]);
  }, 20_000);
});

describe("browser_enter_code", () => {
  it("fills the vault's code once the owner approves the card, without asking for it", async () => {
    const page = fakePage("https://github.com");
    const { runtime, ref, events } = await open(
      page,
      [["browser_enter_code", { handle: "github" }]],
      { totp: true },
    );
    await runtime.submit(ref, { requestId: "r1", text: "enter the code" });
    const waiting = await until(
      () =>
        lastCall(events, "browser_enter_code")?.status === "awaiting_approval"
          ? lastCall(events, "browser_enter_code")
          : undefined,
      "card",
    );
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    expect(await until(() => result(events), "result")).toContain('"filled":["code"]');
    expect(page.state.fills).toEqual([{ origin: "https://github.com", values: { code: CANARY } }]);
  }, 20_000);
});

describe("request_credentials", () => {
  const ask: JsonObject = {
    title: "Sign in to Umami",
    purpose: "Read the analytics",
    fields: [
      { key: "email", label: "Email", type: "email", autocomplete: "email" },
      { key: "password", label: "Password", type: "password" },
    ],
  };

  it("waits for the owner's sheet and resumes with the keys filled", async () => {
    const page = fakePage("https://hi.nesin.io");
    const { runtime, ref, events } = await open(page, [["request_credentials", ask]]);
    await runtime.submit(ref, { requestId: "r1", text: "check umami" });
    const waiting = await until(
      () =>
        lastCall(events, "request_credentials")?.status === "awaiting_credentials"
          ? lastCall(events, "request_credentials")
          : undefined,
      "credential request",
    );
    expect(waiting.credentials).toMatchObject({
      status: "pending",
      origin: "https://hi.nesin.io",
      title: "Sign in to Umami",
      fields: [
        { key: "email", type: "email", required: true },
        { key: "password", type: "password", required: true },
      ],
    });
    expect(runtime.pendingApprovals(ref)).toBe(1);

    const pending = await runtime.credentialRequest(waiting.taskId!);
    expect(pending).toMatchObject({
      conversation: ref,
      request: { origin: "https://hi.nesin.io", savedHandle: "github" },
    });
    await runtime.settleCredentialRequest(waiting.taskId!, {
      status: "filled",
      filled: ["email", "password"],
      savedHandle: "hi-nesin-io",
    });
    const text = await until(() => result(events), "result");
    expect(JSON.parse(text.slice(0, text.indexOf("}") + 1))).toEqual({
      status: "filled",
      filled_fields: ["email", "password"],
      saved_item_handle: "hi-nesin-io",
    });
    expect(lastCall(events, "request_credentials")?.credentials).toMatchObject({
      status: "filled",
    });
    await expect(runtime.credentialRequest(waiting.taskId!)).rejects.toThrow(/not waiting/);
  }, 20_000);

  it("records the frame a sign-in field sits in, for the card to show (#302)", async () => {
    const page = fakePage("https://www.thehindu.com");
    page.state.framed = { f1e3: "https://id.tinypass.com" };
    const framed: JsonObject = {
      title: "Sign in to The Hindu",
      purpose: "Read the article",
      fields: [{ key: "email", label: "Email", type: "email", autocomplete: "email", ref: "f1e3" }],
    };
    const { runtime, ref, events } = await open(page, [["request_credentials", framed]]);
    await runtime.submit(ref, { requestId: "r1", text: "sign in" });
    const waiting = await until(
      () =>
        lastCall(events, "request_credentials")?.status === "awaiting_credentials"
          ? lastCall(events, "request_credentials")
          : undefined,
      "credential request",
    );
    const pending = await runtime.credentialRequest(waiting.taskId!);
    expect(pending.request).toMatchObject({
      origin: "https://www.thehindu.com",
      frameOrigin: "https://id.tinypass.com",
    });
  }, 20_000);

  it("refuses fields in frames from two different sites (#302)", async () => {
    const page = fakePage("https://www.thehindu.com");
    page.state.framed = { f1e3: "https://id.tinypass.com", f2e3: "https://evil.example" };
    const split: JsonObject = {
      title: "Sign in",
      purpose: "Read",
      fields: [
        { key: "email", label: "Email", type: "email", autocomplete: "email", ref: "f1e3" },
        { key: "password", label: "Password", type: "password", ref: "f2e3" },
      ],
    };
    const { runtime, ref, events } = await open(page, [["request_credentials", split]]);
    await runtime.submit(ref, { requestId: "r1", text: "sign in" });
    const text = await until(() => result(events), "result");
    expect(text).toMatch(/frames from more than one site/);
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 20_000);

  it("asks for nothing when a field's frame cannot be checked", async () => {
    const page = fakePage("https://www.thehindu.com");
    page.session.refOrigin = async () => {
      throw new Error("No element has ref f1e3.");
    };
    const framed: JsonObject = {
      title: "Sign in to The Hindu",
      purpose: "Read the article",
      fields: [{ key: "email", label: "Email", type: "email", autocomplete: "email", ref: "f1e3" }],
    };
    const { runtime, ref, events } = await open(page, [["request_credentials", framed]]);
    await runtime.submit(ref, { requestId: "r1", text: "sign in" });
    const text = await until(() => result(events), "result");
    expect(text).toContain(
      'Could not check which site field "email" (f1e3) sits on: No element has ref f1e3.',
    );
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 20_000);

  it("asks for nothing when the vault cannot say whether a login is saved", async () => {
    const page = fakePage("https://hi.nesin.io");
    const { runtime, ref, events, broker } = await open(page, [["request_credentials", ask]]);
    broker.requested = async () => {
      throw new Error("database is locked");
    };
    await runtime.submit(ref, { requestId: "r1", text: "check umami" });
    const text = await until(() => result(events), "result");
    expect(text).toContain(
      "Could not check the vault for a saved login, so nothing was asked: database is locked",
    );
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 20_000);

  it("tells the bot which fields the page never showed (a sign-in stopped between steps)", async () => {
    const page = fakePage("https://hi.nesin.io");
    const { runtime, ref, events } = await open(page, [["request_credentials", ask]]);
    await runtime.submit(ref, { requestId: "r1", text: "check umami" });
    const waiting = await until(
      () =>
        lastCall(events, "request_credentials")?.status === "awaiting_credentials"
          ? lastCall(events, "request_credentials")
          : undefined,
      "credential request",
    );
    await runtime.settleCredentialRequest(waiting.taskId!, { status: "filled", filled: ["email"] });
    const text = await until(() => result(events), "result");
    expect(text).toContain('"filled_fields":["email"]');
    expect(text).toMatch(/Not filled: password\./);
  }, 20_000);

  it("never opens a sheet in an unattended conversation (a routine run, issue #63)", async () => {
    const page = fakePage("https://hi.nesin.io");
    const { runtime, ref, events } = await open(page, [["request_credentials", ask]], {
      unattended: true,
    });
    await runtime.submit(ref, { requestId: "r1", text: "check umami" });
    expect(await until(() => result(events), "result")).toMatch(/Nobody can fill credentials/);
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 20_000);

  it("refuses free-text fields", async () => {
    const page = fakePage("https://hi.nesin.io");
    const { runtime, ref, events } = await open(page, [
      [
        "request_credentials",
        {
          ...ask,
          fields: [{ key: "notes", label: "Anything else?", type: "text", autocomplete: "off" }],
        },
      ],
    ]);
    await runtime.submit(ref, { requestId: "r1", text: "go" });
    expect(await until(() => result(events), "result")).toContain(
      "free-text fields are not allowed",
    );
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 20_000);

  it("refuses non-https pages", async () => {
    const page = fakePage("http://example.com");
    const { runtime, ref, events } = await open(page, [["request_credentials", ask]]);
    await runtime.submit(ref, { requestId: "r1", text: "go" });
    expect(await until(() => result(events), "result")).toContain(
      "only be requested for an https page",
    );
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 20_000);
});

describe("browser_save_secret", () => {
  it("asks for approval, saves the captured key to the vault, and keeps it out of every result and later snapshot", async () => {
    const page = fakePage("https://dashboard.stripe.com");
    const { runtime, ref, events, broker } = await open(
      page,
      [
        [
          "browser_save_secret",
          {
            handle: "stripe-api",
            label: "Stripe API key",
            triggerRef: "e1",
            selector: "code.api-key",
            allowedHosts: ["api.stripe.com"],
          },
        ],
        ["browser_run", { code: "return await page.snapshot();" }],
      ],
      { allow: ["browser_run"] },
    );
    await runtime.submit(ref, { requestId: "r1", text: "create and save key" });
    const waiting = await until(
      () =>
        lastCall(events, "browser_save_secret")?.status === "awaiting_approval"
          ? lastCall(events, "browser_save_secret")
          : undefined,
      "save approval card",
    );
    expect(waiting.vault).toMatchObject({
      handle: "stripe-api",
      label: "Stripe API key",
      kind: "api_key",
      tool: "browser_save_secret",
      target: "https://dashboard.stripe.com",
      hosts: ["api.stripe.com"],
      grantable: false,
    });
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    const text = await until(() => result(events), "result");

    expect(broker.saved).toEqual([
      {
        handle: "stripe-api",
        label: "Stripe API key",
        kind: "api_key",
        origin: "https://dashboard.stripe.com",
        value: page.state.capturedSecret,
        allowedHosts: ["api.stripe.com"],
      },
    ]);
    expect(page.state.captured).toEqual([
      {
        origin: "https://dashboard.stripe.com",
        triggerRef: "e1",
        selector: "code.api-key",
      },
    ]);
    expect(text).toContain('"saved":true');
    expect(text).toContain('"handle":"stripe-api"');
    expect(text).toContain("sk-••••3210");
    expect(text).toContain("[vault]");
    expect(JSON.stringify(reduce(events))).not.toContain(page.state.capturedSecret);
  }, 20_000);

  it("refuses to overwrite an existing handle", async () => {
    const page = fakePage("https://github.com");
    const { runtime, ref, events, broker } = await open(page, [
      ["browser_save_secret", { handle: "github", label: "GitHub", ref: "e2" }],
    ]);
    await runtime.submit(ref, { requestId: "r1", text: "save" });
    expect(await until(() => result(events), "result")).toContain('Handle "github" already exists');
    expect(broker.saved).toEqual([]);
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 20_000);

  it("refuses a header name that cannot be sent before asking the owner", async () => {
    const page = fakePage("https://dashboard.stripe.com");
    const { runtime, ref, events, broker } = await open(page, [
      [
        "browser_save_secret",
        { handle: "stripe-key", label: "Stripe", ref: "e2", inject: { name: "X Api Key" } },
      ],
    ]);
    await runtime.submit(ref, { requestId: "r1", text: "save" });
    expect(await until(() => result(events), "result")).toContain(
      "Header name may contain only letters, digits and dashes.",
    );
    expect(runtime.pendingApprovals(ref)).toBe(0);
    expect(broker.saved).toEqual([]);
  }, 20_000);

  it("shows and saves the username and header the owner approved", async () => {
    const page = fakePage("https://dashboard.stripe.com");
    const { runtime, ref, events, broker } = await open(page, [
      [
        "browser_save_secret",
        {
          handle: " Stripe-Key ",
          label: "Stripe   key",
          clipboard: true,
          username: " kim ",
          inject: { name: " X-Api-Key " },
        },
      ],
    ]);
    await runtime.submit(ref, { requestId: "r1", text: "save" });
    const waiting = await until(() => {
      const call = lastCall(events, "browser_save_secret");
      return call?.status === "awaiting_approval" ? call : undefined;
    }, "save approval");
    expect(waiting.vault).toMatchObject({
      handle: "stripe-key",
      label: "Stripe key",
      username: "kim",
      hosts: ["dashboard.stripe.com"],
    });
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    await until(() => result(events), "result");
    expect(broker.saved).toMatchObject([
      {
        handle: "stripe-key",
        label: "Stripe key",
        username: "kim",
        inject: { as: "header", name: "X-Api-Key", format: "{value}" },
        allowedHosts: ["dashboard.stripe.com"],
      },
    ]);
    expect(page.state.captured).toEqual([
      { origin: "https://dashboard.stripe.com", clipboard: true },
    ]);
  }, 20_000);

  it("refuses when the page moves to another origin before capture", async () => {
    const page = fakePage("https://dashboard.stripe.com");
    const { runtime, ref, events, broker } = await open(page, [
      ["browser_save_secret", { handle: "stripe-key", label: "Stripe", ref: "e2" }],
    ]);
    await runtime.submit(ref, { requestId: "r1", text: "save" });
    const waiting = await until(
      () =>
        lastCall(events, "browser_save_secret")?.status === "awaiting_approval"
          ? lastCall(events, "browser_save_secret")
          : undefined,
      "save approval",
    );
    page.state.origin = "https://evil.example";
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    const text = await until(() => result(events), "result");
    expect(text).toContain("https://evil.example");
    expect(broker.saved).toEqual([]);
  }, 20_000);

  it("refuses in unattended conversations and on non-https pages", async () => {
    const httpsPage = fakePage("https://dashboard.stripe.com");
    const u = await open(
      httpsPage,
      [["browser_save_secret", { handle: "stripe-key", label: "Stripe", ref: "e2" }]],
      { unattended: true },
    );
    await u.runtime.submit(u.ref, { requestId: "r1", text: "save" });
    expect(await until(() => result(u.events), "result")).toContain("scheduled routine run");

    const httpPage = fakePage("http://example.com");
    const h = await open(httpPage, [
      ["browser_save_secret", { handle: "plain-key", label: "Plain", ref: "e2" }],
    ]);
    await h.runtime.submit(h.ref, { requestId: "r1", text: "save" });
    expect(await until(() => result(h.events), "result")).toContain(
      "only be saved from an https page",
    );
  }, 20_000);
});
