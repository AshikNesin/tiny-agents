import { describe, expect, it, vi } from "vite-plus/test";
import {
  cleanIntent,
  intentPrompt,
  writeIntent,
} from "../../../../apps/web/src/server/api/bots/tool-intent";
import type {
  SideCaller,
  SideCallRequest,
} from "../../../../apps/web/src/server/api/bots/side-call";

const bot = { id: "b1", modelId: "m_fast" };

function caller(reply: string | undefined): SideCaller & { requests: SideCallRequest[] } {
  const requests: SideCallRequest[] = [];
  return {
    requests,
    complete: vi.fn(async (request: SideCallRequest) => {
      requests.push(request);
      return reply;
    }),
  };
}

const script = {
  id: "call-1",
  name: "codemode",
  args: { code: "const r = await tools.browser_run({ code: \"await page.goto('nesin.io')\" });" },
};

describe("a tool call's intent", () => {
  it("is the call's own line when it states one, with no model call", async () => {
    const side = caller("ignored");
    const stated = { ...script, args: { ...script.args, intent: "Check nesin.io is up" } };
    expect(await writeIntent(stated, bot, side)).toBe("Check nesin.io is up");
    expect(side.complete).not.toHaveBeenCalled();
    const long = { ...script, args: { ...script.args, intent: "a".repeat(200) } };
    expect(await writeIntent(long, bot, side)).toBe("a".repeat(160));
  });

  it("asks the cheap title model once per call, within 3 seconds, and keeps the answer", async () => {
    const side = caller('"Open nesin.io to check the deployed page."');
    const call = { ...script, id: "call-cached" };
    expect(await writeIntent(call, bot, side)).toBe("Open nesin.io to check the deployed page");
    expect(await writeIntent(call, bot, side)).toBe("Open nesin.io to check the deployed page");
    expect(side.complete).toHaveBeenCalledTimes(1);
    expect(side.requests[0]).toMatchObject({
      role: "chat_title",
      botModelId: "m_fast",
      timeoutMs: 3_000,
      label: "Tool intent",
    });
    expect(side.requests[0]!.user).toContain("Tool: codemode");
  });

  it("is null when no model is set up, or the model times out, and is asked again later", async () => {
    expect(await writeIntent({ ...script, id: "call-none" }, bot, undefined)).toBeNull();
    const silent = caller(undefined);
    const call = { ...script, id: "call-timeout" };
    expect(await writeIntent(call, bot, silent)).toBeNull();
    expect(await writeIntent(call, bot, silent)).toBeNull();
    expect(silent.complete).toHaveBeenCalledTimes(2);
  });

  it("sends at most the first 2,000 characters of the arguments", () => {
    const long = { id: "c", name: "exec", args: { command: "x".repeat(5_000) } };
    const { user } = intentPrompt(long);
    expect(user.length).toBeLessThan(2_100);
  });
});

describe("cleaning the model's line", () => {
  it("keeps one plain line, without quotes, label or period", () => {
    expect(cleanIntent("Intent: “Run the bot-avatar tests.”\nmore")).toBe(
      "Run the bot-avatar tests",
    );
    expect(cleanIntent("<think>hmm</think>\nOpen the deploy page")).toBe("Open the deploy page");
  });

  it("refuses code, and caps a long line with an ellipsis", () => {
    expect(cleanIntent("const r = await tools.browser_run({ code });")).toBeNull();
    expect(cleanIntent("   ")).toBeNull();
    const line = cleanIntent(`Check ${"very ".repeat(30)}long`)!;
    expect(line).toHaveLength(80);
    expect(line.endsWith("…")).toBe(true);
  });
});
