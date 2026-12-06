import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { AgentRuntime } from "../../../packages/agent/src/runtime";
import type { ActivityChange, ConversationRef } from "../../../packages/agent/src/types";
import { startSettledPipeline } from "../../../apps/web/src/server/api/bots/bots.settled";
import type { SideCallRequest } from "../../../apps/web/src/server/api/bots/side-call";
import { memoryPlugin } from "../../../apps/web/src/server/api/memories/memories.plugin";
import { startPlugins } from "../../../apps/web/src/server/plugins";
import type { Notifier } from "../../../apps/web/src/server/api/notifications/notifications.wiring";
import {
  awaitingApproval,
  mailCapability,
  openEngine,
  watch,
  type WatchedChat,
} from "../app/agent/engine-harness";
import { resetAppTables, seedBot, until } from "../fixtures";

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
  await resetAppTables();
});

async function setup() {
  const engine = await openEngine("claude-code", { capabilities: [mailCapability([])] });
  const { runtime } = engine;
  cleanup.push(() => runtime.close());
  const ref = await runtime.createConversation({
    modelId: engine.modelId,
    systemPrompt: "",
    capabilities: { enabled: ["mail"], permissions: {} },
  });
  await seedBot({ name: "Mailer", conversationId: String(ref) });
  const captures: SideCallRequest[] = [];
  const plugins = startPlugins(
    {
      runtime,
      sideCaller: {
        complete: async (request) => {
          captures.push(request);
          return "[]";
        },
      },
    },
    [memoryPlugin],
  );
  cleanup.push(() => plugins.stop());
  const stop = startSettledPipeline(runtime, {
    notifier: silentNotifier,
    listeners: plugins.listeners,
  });
  cleanup.push(stop);
  const activity: ActivityChange[] = [];
  const off = runtime.onActivity((change) => {
    if (change.conversation === ref) activity.push(change);
  });
  cleanup.push(() => void off());
  const chat = await watch(runtime, ref);
  cleanup.push(() => chat.stop());
  return { ...engine, ref, captures, activity, chat };
}

async function stoppedWhileWaiting(
  runtime: AgentRuntime,
  send: (ref: ConversationRef, input: { requestId: string; text: string }) => Promise<void>,
  chat: WatchedChat,
  ref: ConversationRef,
  n: number,
) {
  await send(ref, {
    requestId: `c16-${n}`,
    text: `Please send_email ana${n}@x.dev about the quarterly numbers`,
  });
  await until(async () => {
    const call = await awaitingApproval(chat, "send_email");
    return call.args.to === `ana${n}@x.dev`;
  }, `turn ${n}'s approval card`);
  await runtime.abort(ref);
  await until(
    () => runtime.pendingApprovals(ref) === 0 && !runtime.isBusy(ref),
    "the stopped turn to drop its approval",
  );
}

const idleCount = (activity: ActivityChange[]) => activity.filter((change) => !change.busy).length;

describe("C16: a second idle edge after a stopped Claude plan turn", () => {
  it("narrow: a plain turn on the same engine emits one idle change", async () => {
    const { runtime, send, ref, activity } = await setup();
    await send(ref, { requestId: "c16-plain", text: "hello there" });
    await until(async () => {
      const state = await runtime.readChat(ref);
      return !state.busy && state.messages.at(-1)?.text === "Echo: hello there";
    }, "the plain reply");
    expect(idleCount(activity)).toBe(1);
  }, 15_000);

  it("emits two idle changes per stopped turn, so three turns reach the 6-turn capture limit", async () => {
    const { runtime, send, chat, ref, activity, captures } = await setup();

    await stoppedWhileWaiting(runtime, send, chat, ref, 1);
    expect(
      activity.map(({ busy, approvals, questions }) => ({ busy, approvals, questions })),
    ).toEqual([
      { busy: true, approvals: 0, questions: 0 },
      { busy: true, approvals: 1, questions: 0 },
      { busy: false, approvals: 1, questions: 0 },
      { busy: false, approvals: 0, questions: 0 },
    ]);

    await stoppedWhileWaiting(runtime, send, chat, ref, 2);
    expect(idleCount(activity)).toBe(4);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(captures).toHaveLength(0);

    await stoppedWhileWaiting(runtime, send, chat, ref, 3);
    expect(idleCount(activity)).toBe(6);
    await until(() => captures.length > 0, "the turn-limit capture");
    expect(captures).toHaveLength(1);
    expect(captures[0]).toMatchObject({ role: "memory_capture", label: "Memory capture" });
    expect(captures[0]!.system).toContain("Owner: Please send_email ana3@x.dev");
  }, 30_000);
});
