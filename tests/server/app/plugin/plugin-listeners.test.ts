import { afterEach, describe, expect, it } from "vite-plus/test";
import { definePlugin } from "../../../../packages/plugin/src/index";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  pluginHooks,
  startPlugins,
  type AppPlugin,
  type StartedPlugins,
} from "../../../../apps/web/src/server/plugins";
import { awaitingApproval, mailCapability, openEngine, watch } from "../agent/engine-harness";
import { until } from "../../fixtures/until";

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

describe("plugin listeners", () => {
  it("hear a message, the turn starting, the approval and the finished tool", async () => {
    const heard: [string, unknown][] = [];
    const record = (event: string) => (payload: unknown) => void heard.push([event, payload]);
    const listener: AppPlugin = definePlugin({
      id: "audit",
      start: () => ({
        on: {
          "message.received": record("message.received"),
          "turn.started": record("turn.started"),
          "tool.finished": record("tool.finished"),
          "approval.waiting": record("approval.waiting"),
          "approval.answered": record("approval.answered"),
        },
      }),
    });
    const sent: string[] = [];
    const engine = await openEngine("pi", {
      capabilities: [mailCapability(sent)],
      hooks: () => pluginHooks([listener]),
    });
    const runtime: AgentRuntime = engine.runtime;
    cleanup.push(() => runtime.close());
    const started: StartedPlugins = startPlugins({ runtime, sideCaller: undefined }, [listener]);
    cleanup.push(() => started.stop());
    const ref = await runtime.createConversation({
      modelId: engine.modelId,
      systemPrompt: "",
      capabilities: { enabled: ["mail"], permissions: {} },
    });
    const chat = await watch(runtime, ref);
    cleanup.push(() => chat.stop());

    await engine.send(ref, { requestId: "r1", text: "send_email ana@x.dev" });
    const waiting = await awaitingApproval(chat, "send_email");
    await runtime.decideApproval(ref, waiting.taskId!, "approved");
    await until(() => heard.some(([event]) => event === "tool.finished"), "the tool to finish");
    await until(() => heard.some(([event]) => event === "approval.answered"), "the answer");

    expect(heard).toEqual(
      expect.arrayContaining([
        ["message.received", { conversationId: ref, text: "send_email ana@x.dev" }],
        ["turn.started", { conversationId: ref }],
        ["approval.waiting", { conversationId: ref, taskId: waiting.taskId, tool: "send_email" }],
        ["approval.answered", { conversationId: ref, taskId: waiting.taskId }],
        ["tool.finished", { conversationId: ref, name: "send_email", isError: false }],
      ]),
    );
    expect(heard.filter(([event]) => event === "turn.started")).toHaveLength(1);
  }, 15_000);

  it("keep running the turn when a listener throws", async () => {
    const broken: AppPlugin = definePlugin({
      id: "broken",
      start: () => ({
        on: {
          "message.received": () => {
            throw new Error("boom");
          },
        },
      }),
    });
    const engine = await openEngine("pi", { hooks: () => pluginHooks([broken]) });
    cleanup.push(() => engine.runtime.close());
    const started = startPlugins({ runtime: engine.runtime, sideCaller: undefined }, [broken]);
    cleanup.push(() => started.stop());
    const ref = await engine.runtime.createConversation({
      modelId: engine.modelId,
      systemPrompt: "",
    });
    const chat = await watch(engine.runtime, ref);
    cleanup.push(() => chat.stop());
    await engine.send(ref, { requestId: "r1", text: "hello" });
    await until(
      () => chat.state()?.messages.find((message) => message.text === "Echo: hello"),
      "reply",
    );
  }, 15_000);
});
