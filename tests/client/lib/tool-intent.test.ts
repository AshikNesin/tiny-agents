import { describe, expect, it } from "vite-plus/test";
import { approvalText, NO_TOOL_LABELS, stepParts } from "@/lib/tool-call-text";
import { codeArg, commandParts, draftIntent, intentTarget, statedIntent } from "@/lib/tool-intent";
import type { ChatToolCall } from "@/lib/chat-types";

const call = (name: string, args: Record<string, unknown>): ChatToolCall => ({
  id: "c1",
  name,
  args,
  status: "awaiting_approval",
  taskId: 7,
});

const script =
  "const r = await tools.browser_run({ code: \"await page.goto('https://nesin.io/orukey/'); return await page.title();\" });\nreturn r;";

const labels = {
  done: { codemode: "Ran script", exec: "Ran a command", browser_navigate: "Opened a page" },
  ask: { codemode: "run a script", exec: "run a command", browser_navigate: "open a page" },
  toolkit: {},
};

describe("the intent a call states", () => {
  it("is the model's own line, on one line", () => {
    expect(
      statedIntent(call("exec", { intent: "  Run the bot-avatar\n tests ", command: "x" })),
    ).toBe("Run the bot-avatar tests");
    expect(statedIntent(call("exec", { command: "x" }))).toBeUndefined();
    expect(statedIntent(call("exec", { intent: " \n ", command: "x" }))).toBeUndefined();
  });

  it("is clipped to 120 characters for a row", () => {
    const long = statedIntent(call("exec", { intent: "word ".repeat(40), command: "x" }));
    expect(long).toBe(`${"word ".repeat(23)}word…`);
  });

  it("is read through call_tool", () => {
    const via = call("call_tool", {
      name: "browser_run",
      arguments: { intent: "Check the deployed page", code: "await page.goto('a.b')" },
    });
    expect(statedIntent(via)).toBe("Check the deployed page");
  });
});

describe("the drafted intent, shown until a model writes one", () => {
  it("names the tools a script uses and the page it opens, never the raw code", () => {
    expect(draftIntent(call("codemode", { code: script }), "run a script")).toBe(
      "Run a script that uses browser_run on nesin.io/orukey",
    );
    expect(draftIntent(call("codemode", { code: "return 1 + 1;" }), "run a script")).toBe(
      "Run a script",
    );
  });

  it("names browser code by the page it goes to", () => {
    expect(
      draftIntent(call("browser_run", { code: "await page.goto('nesin.io/orukey')" }), "run code"),
    ).toBe("Run browser code on nesin.io/orukey");
  });

  it("names a command by its program and the folder it runs in", () => {
    const command =
      "cd /home/exedev/tiny-agents-code/AshikNesin--tiny-agents && CI=1 pnpm test -- bot-avatar";
    expect(draftIntent(call("exec", { command }), "run a command")).toBe(
      "Run pnpm test in AshikNesin--tiny-agents",
    );
    expect(commandParts("ls -la")).toEqual({ program: "ls" });
  });

  it("says where an API request goes", () => {
    expect(
      draftIntent(
        call("http_request", { url: "https://api.github.com/repos/x", method: "POST" }),
        "call an API",
      ),
    ).toBe("Send a POST request to api.github.com/repos/x");
  });

  it("falls back to the ask label and the target for any other tool", () => {
    expect(draftIntent(call("read_file", { path: "/tmp/a.txt" }), "read a file")).toBe(
      "Read a file /tmp/a.txt",
    );
  });
});

describe("the key target", () => {
  it("is the page, the program or the path", () => {
    expect(intentTarget(call("browser_navigate", { url: "https://nesin.io/orukey/" }))).toBe(
      "nesin.io/orukey",
    );
    expect(intentTarget(call("exec", { command: "cd /x && git status" }))).toBe("git status");
    expect(intentTarget(call("write_file", { path: "notes/today.md" }))).toBe("notes/today.md");
  });

  it("knows scripts from commands", () => {
    expect(codeArg(call("codemode", { code: "return 1" }))).toMatchObject({ kind: "script" });
    expect(codeArg(call("exec", { command: "ls" }))).toMatchObject({ kind: "command" });
    expect(codeArg(call("web_search", { query: "cats" }))).toBeNull();
  });
});

describe("a step row", () => {
  it("leads with the drafted line, unless it would only repeat a short command", () => {
    expect(stepParts(call("exec", { command: "cd /x/app && pnpm test" }), labels)).toMatchObject({
      intent: "Run pnpm test in app",
      detail: "cd /x/app && pnpm test",
      code: true,
    });
    const short = stepParts(call("exec", { command: "ls" }), labels);
    expect(short.intent).toBeUndefined();
    expect(short).toMatchObject({ label: "Ran a command", detail: "ls", code: true });
  });
});

describe("an approval's wording", () => {
  it("leads with the stated intent and puts the script behind Show script", () => {
    const text = approvalText(
      call("codemode", { intent: "Open nesin.io/orukey to check the deployed page", code: script }),
      "Engineer",
      labels,
    );
    expect(text.title).toBe("Engineer wants to open nesin.io/orukey to check the deployed page");
    expect(text.title).not.toContain("const r");
    expect(text).toMatchObject({
      tool: "codemode",
      target: "nesin.io/orukey",
      wantsWrittenIntent: false,
      disclosure: { label: "Show script", text: script, lang: "javascript" },
    });
    expect(text.foldedPayload).toBeUndefined();
  });

  it("drafts a line for a script with no intent, and asks for a written one", () => {
    const text = approvalText(call("codemode", { code: script }), "Engineer", labels);
    expect(text.title).toBe(
      "Engineer wants to run a script that uses browser_run on nesin.io/orukey",
    );
    expect(text.wantsWrittenIntent).toBe(true);
  });

  it("swaps in the written line when it arrives", () => {
    const text = approvalText(
      call("codemode", { code: script }),
      "Engineer",
      labels,
      "Check that nesin.io/orukey is live",
    );
    expect(text.title).toBe("Engineer wants to check that nesin.io/orukey is live");
  });

  it("puts a command behind Show command", () => {
    const text = approvalText(call("exec", { command: "pnpm test" }), "Engineer", labels);
    expect(text.title).toBe("Engineer wants to run pnpm test");
    expect(text.disclosure).toEqual({ label: "Show command", text: "pnpm test", lang: "bash" });
  });

  it("asks for a written line for a tool it has no words for, and not for one it has", () => {
    expect(
      approvalText(call("mcp__notion__search_pages", { q: "x" }), "E", NO_TOOL_LABELS)
        .wantsWrittenIntent,
    ).toBe(true);
    expect(
      approvalText(call("browser_navigate", { url: "https://a.b" }), "E", labels)
        .wantsWrittenIntent,
    ).toBe(false);
  });
});
