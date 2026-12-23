import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { definePlugin } from "../../../../packages/plugin/src/index";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  pluginHooks,
  startPlugins,
  type AppPlugin,
  type StartedPlugins,
} from "../../../../apps/web/src/server/plugins";
import { turnLifecycle } from "../../../../apps/web/src/server/api/bots/bots.settled";
import type { Notifier } from "../../../../apps/web/src/server/api/notifications/notifications.wiring";
import { awaitingApproval, mailCapability, openEngine, watch } from "../agent/engine-harness";
import { resetAppTables } from "../../fixtures";
import { until } from "../../fixtures/until";
import { FIXED_NOW } from "../../../test-clock";

const silentNotifier = {
  notify: () => undefined,
  cancel: () => undefined,
  getSettings: async () => ({ longRunMinutes: 1_000, reminderMinutes: 0 }),
  defineEvents: () => undefined,
} as unknown as Notifier;

const cleanup: (() => Promise<void> | void)[] = [];
beforeEach(resetAppTables);
afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
});

describe("the turn lifecycle", () => {
  it("tells a plugin every event of a turn, once each, ending with the turn and its start time", async () => {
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
          "turn.ended": ({ conversationId, startedAt }) =>
            void heard.push(["turn.ended", { conversationId, startedAt }]),
        },
      }),
    });
    const turns = turnLifecycle();
    const sent: string[] = [];
    const engine = await openEngine({
      capabilities: [mailCapability(sent)],
      hooks: () => [...pluginHooks([listener]), turns.hooks],
    });
    const runtime: AgentRuntime = engine.runtime;
    cleanup.push(() => runtime.close());
    const started: StartedPlugins = startPlugins({ runtime, sideCaller: undefined }, [listener]);
    cleanup.push(() => started.stop());
    const stopTurns = turns.start(runtime, {
      notifier: silentNotifier,
      listeners: started.listeners,
    });
    cleanup.push(stopTurns);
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
    await until(() => heard.some(([event]) => event === "turn.ended"), "the turn to end");

    expect(heard).toEqual(
      expect.arrayContaining([
        ["message.received", { conversationId: ref, text: "send_email ana@x.dev" }],
        ["turn.started", { conversationId: ref }],
        ["approval.waiting", { conversationId: ref, taskId: waiting.taskId, tool: "send_email" }],
        ["approval.answered", { conversationId: ref, taskId: waiting.taskId }],
        ["tool.finished", { conversationId: ref, name: "send_email", isError: false }],
        ["turn.ended", { conversationId: ref, startedAt: Date.parse(FIXED_NOW) }],
      ]),
    );
    const events = heard.map(([event]) => event);
    expect([...events].sort()).toEqual([
      "approval.answered",
      "approval.waiting",
      "message.received",
      "tool.finished",
      "turn.ended",
      "turn.started",
    ]);
    expect(events.at(-1)).toBe("turn.ended");

    stopTurns();
    heard.length = 0;
    await engine.send(ref, { requestId: "r2", text: "hello" });
    await until(
      () => chat.state()?.messages.find((message) => message.text === "Echo: hello"),
      "the reply after stopping",
    );
    expect(heard).toEqual([]);
  }, 15_000);

  it("keeps running the turn when a listener throws", async () => {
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
    const turns = turnLifecycle();
    const engine = await openEngine({
      hooks: () => [...pluginHooks([broken]), turns.hooks],
    });
    cleanup.push(() => engine.runtime.close());
    const started = startPlugins({ runtime: engine.runtime, sideCaller: undefined }, [broken]);
    cleanup.push(() => started.stop());
    cleanup.push(
      turns.start(engine.runtime, { notifier: silentNotifier, listeners: started.listeners }),
    );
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

  it("stops the old version of a swapped plugin and tells the new one how the next turn ends", async () => {
    const heard: string[] = [];
    const version = (name: string): AppPlugin =>
      definePlugin({
        id: "audit",
        start: () => ({
          on: { "turn.ended": () => void heard.push(`${name} heard the end`) },
          stop: () => void heard.push(`${name} stopped`),
        }),
      });
    const turns = turnLifecycle();
    const engine = await openEngine({ hooks: () => [turns.hooks] });
    const runtime: AgentRuntime = engine.runtime;
    cleanup.push(() => runtime.close());
    const started = startPlugins({ runtime, sideCaller: undefined }, [version("first")]);
    cleanup.push(turns.start(runtime, { notifier: silentNotifier, listeners: started.listeners }));
    const ref = await runtime.createConversation({ modelId: engine.modelId, systemPrompt: "" });

    await started.swap(version("second"));
    await engine.send(ref, { requestId: "r1", text: "hello" });
    await until(() => heard.length >= 2, "the swapped plugin to hear the turn end");

    expect(heard).toEqual(["first stopped", "second heard the end"]);
  }, 15_000);
});
