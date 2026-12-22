import { describe, expect, it } from "vite-plus/test";
import { statedIntent } from "../../../../packages/agent/src/wire";

describe("the intent a tool call states", () => {
  it("is the call's own line, on one line", () => {
    const call = { name: "exec", args: { intent: "  Run the bot-avatar\n tests ", command: "x" } };
    expect(statedIntent(call)).toBe("Run the bot-avatar tests");
  });

  it("is read from the inner call when the bot went through call_tool", () => {
    const via = {
      name: "call_tool",
      args: { name: "browser_run", arguments: { intent: "Check the deployed page", code: "x" } },
    };
    expect(statedIntent(via)).toBe("Check the deployed page");
  });

  it("is nothing when the call states none, or only blank space", () => {
    expect(statedIntent({ name: "exec", args: { command: "x" } })).toBeNull();
    expect(statedIntent({ name: "exec", args: { intent: " \n " } })).toBeNull();
    expect(statedIntent({ name: "exec", args: { intent: 7 } })).toBeNull();
    expect(statedIntent({ name: "exec" })).toBeNull();
  });

  it("is cut at the 160 characters the argument allows", () => {
    expect(statedIntent({ name: "exec", args: { intent: "a".repeat(200) } })).toBe("a".repeat(160));
  });
});
