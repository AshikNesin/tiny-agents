import { describe, expect, it } from "vite-plus/test";
import type { ChatToolCall } from "@/lib/chat-types";
import {
  approvalNote,
  approvalPayload,
  approvalText,
  argSummary,
  credentialRequestText,
  stepParts,
  durationText,
  expiryText,
  NO_TOOL_LABELS,
  stepTitle,
  toolAskLabel,
  toolLabel,
  toolLabelCatalog,
  vaultApprovalText,
  workLine,
  workSummary,
  type ToolLabelCatalog,
} from "@/lib/tool-call-text";

const call = <Extra extends Partial<ChatToolCall>>(name: string, extra = {} as Extra) => {
  const base: ChatToolCall = { id: name, name, args: {}, status: "done" };
  return { ...base, ...extra };
};

const labels: ToolLabelCatalog = toolLabelCatalog([
  {
    name: "Browser",
    tools: [{ name: "browser_navigate", label: "Opened a page", askLabel: "open a page" }],
  },
  {
    name: "Web search",
    tools: [{ name: "web_search", label: "Searched the web", askLabel: "search the web" }],
  },
  { name: "Notion", tools: [{ name: "mcp__notion__search_pages", label: "Search pages" }] },
]);

describe("labels", () => {
  it("builds the catalog from the capabilities' tools; connection tools have no ask label", () => {
    expect(labels).toEqual({
      done: {
        browser_navigate: "Opened a page",
        web_search: "Searched the web",
        mcp__notion__search_pages: "Search pages",
      },
      ask: { browser_navigate: "open a page", web_search: "search the web" },
      toolkit: {
        browser_navigate: "Browser",
        web_search: "Web search",
        mcp__notion__search_pages: "Notion",
      },
    });
  });

  it("labels a tool from the catalog, else its prettified name", () => {
    expect(toolLabel(labels, "browser_navigate")).toBe("Opened a page");
    expect(toolLabel(NO_TOOL_LABELS, "mcp__linear__create_issue")).toBe("Create Issue via linear");
    expect(toolLabel(NO_TOOL_LABELS, "delete_task")).toBe("delete task");
  });

  it("asks in the imperative, else 'use <label>'", () => {
    expect(toolAskLabel(labels, "browser_navigate")).toBe("open a page");
    expect(toolAskLabel(labels, "mcp__notion__search_pages")).toBe("use Search pages");
    expect(toolAskLabel(NO_TOOL_LABELS, "mcp__linear__create_issue")).toBe(
      "use Create Issue via linear",
    );
  });
});

describe("argument summary and step titles", () => {
  it("takes the first telling argument, trimmed, on one line", () => {
    expect(argSummary(call("x", { args: { text: "b", title: "  Fix SSE  " } }))).toBe("Fix SSE");
    expect(argSummary(call("x", { args: { title: " ", query: "q" } }))).toBe("q");
    expect(argSummary(call("x", { args: { foo: "first" } }))).toBe("first");
    expect(argSummary(call("x", { args: { foo: 3 } }))).toBe("");
    expect(argSummary(call("x", { args: { foo: "a   b\tc" } }))).toBe("a b c");
  });

  it("leaves a long command whole for the row to truncate, instead of cutting it mid-word", () => {
    const command =
      "cd /home/exedev/tiny-agents-code/AshikNesin--tiny-agents/checkouts/main && pnpm test";
    expect(argSummary(call("exec", { args: { command } }))).toBe(command);
  });

  it("marks any cut with an ellipsis: a script past its first line, or a value past 300 characters", () => {
    expect(
      argSummary(
        call("codemode", { args: { code: "const r = await tools.code_read({});\nreturn r;" } }),
      ),
    ).toBe("const r = await tools.code_read({});…");
    const long = argSummary(call("x", { args: { url: "u".repeat(400) } }));
    expect(long).toBe(`${"u".repeat(300)}…`);
  });

  it("titles a row by label and summary, with no quotes, and a skill by name", () => {
    expect(stepTitle(call("browser_navigate", { args: { url: "https://a.b" } }), labels)).toBe(
      "Opened a page https://a.b",
    );
    expect(stepTitle(call("web_search"), labels)).toBe("Searched the web");
    expect(stepTitle(call("load_skill", { args: { name: "pdf" } }), labels)).toBe(
      "Loaded a skill pdf",
    );
  });

  it("flags a command or script summary as code, and a query as prose", () => {
    const exec = stepParts(call("exec", { args: { command: "ls -la\npwd" } }), labels);
    expect(exec).toMatchObject({ detail: "ls -la…", code: true });
    expect(stepTitle(call("exec", { args: { command: "ls -la\npwd" } }), labels)).not.toMatch(
      /[“”]/,
    );
    expect(stepParts(call("web_search", { args: { query: "cats" } }), labels)).toMatchObject({
      detail: "cats",
      code: false,
    });
  });

  it("titles a call made through call_tool by the tool it called, as its approval card does", () => {
    const viaCatalog = call("call_tool", {
      args: { name: "browser_navigate", arguments: { url: "https://a.b" } },
    });
    expect(stepTitle(viaCatalog, labels)).toBe("Opened a page https://a.b");
  });
});

describe("approval cards", () => {
  it("puts what the tool says it asks in the title, so a sandbox run names its repository", () => {
    const text = approvalText(
      {
        ...call("code_start", { args: { goal: "Fix the cart total", repo: "acme/shop" } }),
        asking: "code in the sandbox on acme/shop: “Fix the cart total”",
      },
      "Shop bot",
      { done: {}, ask: { code_start: "hand coding work to a worker" }, toolkit: {} },
    );
    expect(text.title).toBe(
      "Shop bot wants to code in the sandbox on acme/shop: “Fix the cart total”",
    );
    expect(text.wantsWrittenIntent).toBe(false);
  });

  it("says what the bot wants to do, with the summary and the always-allow hint", () => {
    const text = approvalText(
      call("browser_navigate", { args: { url: "https://example.com" } }),
      "Engineer",
      labels,
    );
    expect(text).toEqual({
      title: "Engineer wants to open a page: “https://example.com”",
      tool: "browser_navigate",
      target: "example.com",
      wantsWrittenIntent: false,
      alwaysAllowHint: "Approve, and let Engineer open a page without asking",
      allowEveryBotHint: "Approve, and let every bot open a page without asking",
    });
  });

  it("folds a long self-improve payload behind Read more", () => {
    const long = "delegate coding tasks. ".repeat(10);
    expect(approvalPayload(call("update_instructions", { args: { append: "short" } }))).toBe(
      "short",
    );
    const text = approvalText(
      call("update_instructions", { args: { instructions: long } }),
      "Engineer",
      { done: {}, ask: { update_instructions: "update own instructions" }, toolkit: {} },
    );
    expect(text.title).toBe(
      `Engineer wants to update own instructions: “${long.slice(0, 80).trimEnd()}…”`,
    );
    expect(text.foldedPayload).toBe(long);
  });

  it("names the vault item and where it goes, never the value", () => {
    const vault = {
      handle: "vault:github",
      label: "GitHub login",
      kind: "login" as const,
      tool: "browser_fill_secret",
      target: "github.com",
      grantable: true,
      username: "me",
    };
    expect(
      vaultApprovalText(call("browser_fill_secret", { vault, expiresAt: 90_000 }), "Bot", 0),
    ).toEqual({
      title: "Bot wants to fill GitHub login on github.com",
      description:
        "As me. The value goes straight into the page; Bot never sees it. Expires in 2 minutes.",
      grantHint: "Approve and stop asking about vault:github in this chat",
    });
    const card = { ...vault, tool: "http_request", username: undefined };
    expect(
      vaultApprovalText(
        call("http_request", { vault: { ...card, card: { brand: "Visa", last4: "4242" } } }),
        "Bot",
      ),
    ).toMatchObject({
      title: "Bot wants to send Visa ••4242 to github.com",
      description: "The value goes straight into the request; Bot never sees it.",
    });
  });

  it("shows a command's secrets and reach", () => {
    const vault = {
      handle: "h",
      label: "Key",
      kind: "api_key" as const,
      tool: "run_command",
      target: "curl api",
      grantable: false,
      env: ["TOKEN"],
    };
    expect(vaultApprovalText(call("run_command", { vault }), "Bot")).toMatchObject({
      title: "Bot wants to run a command with Key",
      command: "curl api",
      description:
        "TOKEN is set for this command only, and it can reach only nothing. Bot never sees the value, but the command can use it: check what it does.",
    });
  });

  it("describes saving a secret from the browser to the vault", () => {
    const vault = {
      handle: "stripe-api",
      label: "Stripe API key",
      kind: "api_key" as const,
      tool: "browser_save_secret",
      target: "https://dashboard.stripe.com",
      hosts: ["api.stripe.com"],
      grantable: false,
    };
    expect(vaultApprovalText(call("browser_save_secret", { vault }), "Bot")).toMatchObject({
      title: "Bot wants to save Stripe API key from https://dashboard.stripe.com to the vault",
      description:
        "The value is read straight from the page and saved under stripe-api (allowed hosts: api.stripe.com); Bot never sees it.",
    });
  });

  it("shows a command as long as run_command accepts, without clipping it", () => {
    const long = "printf x; ".repeat(2_000);
    expect(long).toHaveLength(20_000);
    const vault = {
      handle: "h",
      label: "Key",
      kind: "api_key" as const,
      tool: "run_command",
      target: long,
      grantable: false,
      env: ["TOKEN"],
    };
    expect(vaultApprovalText(call("run_command", { vault }), "Bot").command).toBe(long);
  });

  it("asks for credentials on the origin's host", () => {
    const credentials = {
      status: "pending" as const,
      origin: "https://x.com/login",
      title: "Sign in",
      purpose: "p",
      fields: [],
    };
    expect(
      credentialRequestText(
        call("request_credentials", { credentials, expiresAt: 60_000 }),
        "Bot",
        0,
      ),
    ).toEqual({
      title: "Bot needs you on x.com",
      description:
        "Sign in. What you type is filled into the page and never shown to Bot. Expires in 1 minute.",
    });
  });

  it("rounds expiry up and never below zero", () => {
    expect(expiryText(undefined)).toBe("");
    expect(expiryText(1, 0)).toBe(" Expires in 1 minute.");
    expect(expiryText(0, 5_000)).toBe(" Expires in 0 minutes.");
  });
});

describe("approval note", () => {
  it.each([
    [undefined, undefined, undefined],
    ["denied by you", "denied", "denied by you"],
    ["nobody answered in time", "approved", "nobody answered in time · approved by you"],
    [undefined, "approved", ""],
    [undefined, "auto", "auto-approved"],
    ["stopped", "auto", "stopped · auto-approved"],
    [undefined, "yolo", "ran without asking"],
    ["stopped", "yolo", "stopped · ran without asking"],
    [undefined, "refused", undefined],
  ] as const)("%s + %s → %s", (note, approval, expected) => {
    expect(approvalNote(note, approval)).toBe(expected);
  });
});

describe("durations", () => {
  it("adds the wait to a finished call's time", () => {
    expect(durationText(call("x"))).toBeUndefined();
    expect(durationText(call("x", { durationMs: 1234 }))).toBe("1.2s");
    expect(durationText(call("x", { durationMs: 1234, waitedMs: 40_000 }))).toBe(
      "1.2s · waited 40s for you",
    );
    expect(durationText(call("x", { durationMs: 125_000, waitedMs: 7_500_000 }))).toBe(
      "2m 5s · waited 2h 5m for you",
    );
  });
});

describe("the one work line above a reply", () => {
  const work = (
    toolCalls: ChatToolCall[],
    extra: Partial<Parameters<typeof workLine>[0]> = {},
  ) => ({
    status: "done",
    toolCalls,
    startedAt: 1_000,
    createdAt: 1_000,
    ...extra,
  });

  it("says what the steps did in plain words, in order, counting repeats and skipping meta tools", () => {
    expect(
      workSummary(
        [call("find_tools"), call("browser_navigate"), call("browser_navigate", { id: "b2" })],
        labels,
      ),
    ).toBe("Opened 2 pages");
    expect(workSummary([call("browser_navigate"), call("web_search")], labels)).toBe(
      "Opened a page and searched the web",
    );
    const memory: ToolLabelCatalog = toolLabelCatalog([
      {
        name: "Memory",
        tools: [
          { name: "memory_search", label: "Searched memory" },
          { name: "read", label: "Read a file" },
          { name: "exec", label: "Ran a command" },
          { name: "process", label: "Managed a background process" },
        ],
      },
    ]);
    expect(
      workSummary(
        [call("memory_search"), call("read"), call("read", { id: "r2" }), call("exec")],
        memory,
      ),
    ).toBe("Searched memory, read 2 files and ran a command");
    expect(
      workSummary(
        [
          call("memory_search"),
          call("read"),
          call("exec"),
          call("process"),
          call("process", { id: "p2" }),
        ],
        memory,
      ),
    ).toBe("Searched memory, read a file and 3 more steps");
    expect(workSummary([call("process"), call("process", { id: "p2" })], memory)).toBe(
      "Managed 2 background processes",
    );
    const sandbox = toolLabelCatalog([
      {
        name: "Files",
        tools: [
          { name: "copy", label: "Copied an attachment to the sandbox" },
          { name: "page", label: "Read page" },
        ],
      },
    ]);
    expect(workSummary([call("copy"), call("copy", { id: "c2" })], sandbox)).toBe(
      "Copied 2 attachments to the sandbox",
    );
    expect(workSummary([call("page"), call("page", { id: "g2" })], sandbox)).toBe(
      "Read page 2 times",
    );
    expect(workSummary([call("find_tools"), call("call_tool")], labels)).toBe(
      "Used tools (2 actions)",
    );
  });

  it("sums a finished turn: what it used, how many actions, what failed, how long it took", () => {
    const calls = [
      call("find_tools", { durationMs: 100 }),
      call("browser_navigate", { durationMs: 1200 }),
      call("browser_navigate", { id: "b2", status: "error", durationMs: 300 }),
    ];
    expect(workLine(work(calls, { createdAt: 92_000 }), labels)).toEqual({
      title: "Opened 2 pages",
      live: false,
      failed: "· 1 failed",
      duration: "1m 31s",
    });
  });

  it("leaves out the time the turn waited on your approval", () => {
    const calls = [
      call("browser_navigate", { durationMs: 1200, waitedMs: 60_000 }),
      call("browser_navigate", { id: "b2", durationMs: 300 }),
    ];
    expect(workLine(work(calls, { createdAt: 92_000 }), labels)?.duration).toBe("31.0s");
  });

  it("titles one action by its step, uses tool time when the turn was one message, and says Thought for reasoning only", () => {
    expect(
      workLine(work([call("web_search", { args: { query: "cats" }, durationMs: 800 })]), labels),
    ).toEqual({
      title: "Searched the web cats",
      step: { name: "web_search", label: "Searched the web", detail: "cats", code: false },
      live: false,
      duration: "800ms",
    });
    expect(workLine(work([], { reasoning: "hmm" }), labels)).toEqual({
      title: "Thought",
      live: false,
    });
    expect(workLine(work([]), labels)).toBeNull();
  });

  it("while the bot works, names the running step and counts up from the turn's start", () => {
    const running = call("browser_navigate", { status: "running", args: { url: "app.bonus.ly" } });
    expect(
      workLine(work([call("web_search"), running], { status: "streaming" }), labels, 83_000),
    ).toEqual({
      title: "Opened a page app.bonus.ly",
      step: {
        name: "browser_navigate",
        label: "Opened a page",
        detail: "app.bonus.ly",
        code: false,
      },
      live: true,
      duration: "1m 22s",
    });
    expect(
      workLine(work([call("web_search")], { status: "streaming", reasoning: "x" }), labels, 6_000),
    ).toEqual({ title: "Thinking…", live: true, duration: "5s" });
  });
});
