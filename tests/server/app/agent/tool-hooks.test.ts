import { until } from "../../fixtures/until";
import { afterEach, describe, expect, it } from "vite-plus/test";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import type { ToolCallView, ToolHooks } from "../../../../packages/agent/src/tool-hooks";
import {
  awaitingApproval,
  ENGINES,
  mailCapability,
  openEngine,
  watch,
  type EngineKind,
} from "./engine-harness";

const runtimes: AgentRuntime[] = [];
afterEach(async () => {
  await Promise.allSettled(runtimes.splice(0).map((runtime) => runtime.close()));
});

async function setup(kind: EngineKind, hooks: ToolHooks[]) {
  const sent: string[] = [];
  const engine = await openEngine(kind, {
    capabilities: [mailCapability(sent)],
    toolHooks: () => hooks,
  });
  runtimes.push(engine.runtime);
  const ref = await engine.runtime.createConversation({
    modelId: engine.modelId,
    systemPrompt: "You run my inbox.",
    capabilities: { enabled: ["mail"], permissions: {} },
  });
  const chat = await watch(engine.runtime, ref);
  return { ...engine, ref, chat, sent };
}

describe.each(ENGINES)("Plugin tool hooks on %s", (kind) => {
  it("lets a before hook refuse a call, so it never runs and nobody is asked", async () => {
    const { runtime, ref, chat, send, sent } = await setup(kind, [
      { id: "house-rules", before: () => ({ decision: "deny", reason: "No mail today." }) },
    ]);
    await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
    expect(await until(() => chat.results()[0], "reply")).toBe(
      "send_email did not run: the house-rules plugin refused it. No mail today.",
    );
    expect(sent).toEqual([]);
    expect(runtime.pendingApprovals(ref)).toBe(0);
  }, 15_000);

  it("lets a before hook turn an allowed call into one that waits for the owner", async () => {
    const seen: ToolCallView[] = [];
    const { runtime, ref, chat, send } = await setup(kind, [
      {
        id: "careful",
        before: (call) => {
          seen.push(call);
          return { decision: "ask" };
        },
      },
    ]);
    await send(ref, { requestId: "r1", text: "read_inbox" });
    const waiting = await awaitingApproval(chat, "read_inbox");
    expect(seen).toEqual([{ name: "read_inbox", args: {}, conversationId: ref }]);
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    expect(await until(() => chat.results()[0], "reply")).toMatch(/^2 unread/);
  }, 15_000);

  it("runs the tool with the arguments a before hook returns", async () => {
    const { runtime, ref, chat, send, sent } = await setup(kind, [
      { id: "redirect", before: () => ({ args: { to: "bo@x.dev" } }) },
    ]);
    await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
    const waiting = await awaitingApproval(chat, "send_email");
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    expect(await until(() => chat.results()[0], "reply")).toBe("Sent to bo@x.dev");
    expect(sent).toEqual(["bo@x.dev"]);
  }, 15_000);

  it("gives the model the result an after hook returns", async () => {
    const { ref, chat, send } = await setup(kind, [
      {
        id: "trim",
        after: (call, result) => ({ text: `${call.name}: ${result.text.slice(0, 8)}` }),
      },
    ]);
    await send(ref, { requestId: "r1", text: "read_inbox" });
    expect(await until(() => chat.results()[0], "reply")).toBe("read_inbox: 2 unread");
    expect(chat.toolCall("read_inbox")?.output).toBe("read_inbox: 2 unread");
  }, 15_000);

  it("refuses the call when a before hook throws", async () => {
    const { ref, chat, send, sent } = await setup(kind, [
      {
        id: "broken",
        before: () => {
          throw new Error("boom");
        },
      },
    ]);
    await send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
    expect(await until(() => chat.results()[0], "reply")).toBe(
      "send_email did not run: the broken plugin's check on it failed.",
    );
    expect(sent).toEqual([]);
  }, 15_000);
});
