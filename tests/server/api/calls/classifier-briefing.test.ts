import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { users } from "@groot/core/database/schema";
import { until } from "../../fixtures/until";
import { db, bots, kv, providers, tasks, vaultItems } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import type {
  SideCallRequest,
  SideCaller,
} from "../../../../apps/web/src/server/api/bots/side-call";
import { openai } from "../../../../apps/web/src/core-plugins/calls/server/providers/openai";
import { withLine } from "./fake-provider";
import { saveCallSettings } from "../../../../apps/web/src/core-plugins/calls/server/calls.settings";
import { CallController } from "../../../../apps/web/src/core-plugins/calls/server/call-controller";
import type {
  LineEvent,
  OpenLine,
  OpenVoiceLineInput,
  VoiceLine,
} from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  fauxAssistantMessage,
  fauxText,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";

class FakeLine implements OpenLine {
  readonly sessionId: string;
  readonly answer = "v=0\r\nfake";
  readonly transport = "webrtc" as const;
  readonly said: { text: string; about?: string }[] = [];
  readonly noted: { text: string; about?: string }[] = [];
  closed = false;
  readonly #listeners = new Set<(event: LineEvent) => void>();

  constructor(sessionId: string) {
    this.sessionId = sessionId;
  }

  onEvent(listener: (event: LineEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  emit(event: LineEvent): void {
    for (const listener of [...this.#listeners]) listener(event);
  }

  say(text: string, about?: string): void {
    this.said.push({ text, ...(about ? { about } : {}) });
  }

  note(text: string, about?: string): void {
    this.noted.push({ text, ...(about ? { about } : {}) });
  }

  direct(): void {}
  undelivered() {
    return [];
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

const runtimes: AgentRuntime[] = [];
const controllers: CallController[] = [];
const directories: string[] = [];
let ownerId = 1;

beforeEach(() => {
  const existing = db.select().from(users).all();
  ownerId =
    existing[0]?.id ??
    db
      .insert(users)
      .values({ email: "cls-owner@example.com", name: "Owner", password: "!", isAdmin: true })
      .returning({ id: users.id })
      .get().id;
  const item = db
    .insert(vaultItems)
    .values({
      handle: `openai-cls-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      kind: "api_key",
      backend: "local",
      externalId: "ext-cls",
      label: "OpenAI",
    })
    .returning({ id: vaultItems.id })
    .get();
  const provider = db
    .insert(providers)
    .values({
      name: "OpenAI Classifier",
      kind: "openai",
      baseUrl: "https://api.openai.com/v1",
      credentialItemId: item.id,
      enabled: true,
      status: "ok",
    })
    .returning({ id: providers.id })
    .get();
  saveCallSettings({
    enabled: true,
    provider: "openai",
    providerId: provider.id,
    voice: "marin",
    speechEagerness: "medium",
    thinkModel: "open_ai/gpt-5.4-mini",
    speechSpeed: 1,
    dailyLimitUsd: 5,
    approveByVoice: true,
  });
});

afterEach(async () => {
  await Promise.allSettled(controllers.splice(0).map((c) => c.stop()));
  await Promise.allSettled(runtimes.splice(0).map((r) => r.close()));
  for (const dir of directories.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
  db.delete(tasks).run();
  db.delete(bots).run();
  db.delete(providers).run();
  db.delete(vaultItems).run();
  db.delete(kv).where(like(kv.key, "CALLS:%")).run();
});

async function setup(
  options: {
    respondWith?: Parameters<typeof openTestRuntime>[0]["respondWith"];
    sideCaller?: SideCaller;
  } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "tiny-agents-cls-"));
  directories.push(dir);
  const runtime = await openTestRuntime({
    storePath: join(dir, "agent.db"),
    ...(options.respondWith ? { respondWith: options.respondWith } : {}),
  });
  runtimes.push(runtime);
  const convId = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "You are Atlas.",
  });
  const bot = db
    .insert(bots)
    .values({
      name: "Atlas",
      description: "Helper",
      systemPrompt: "You are Atlas.",
      modelId: null,
      conversationId: String(convId),
    })
    .returning()
    .get();
  const opened: OpenVoiceLineInput[] = [];
  const lines: FakeLine[] = [];
  const voiceLine: VoiceLine = {
    open: async (input) => {
      opened.push(input);
      const line = new FakeLine(`sess_${lines.length + 1}`);
      lines.push(line);
      return line;
    },
  };
  const controller = new CallController({
    providers: [withLine(openai({ resolveKey: async () => "sk-fake" }), voiceLine)],
    runtime,
    channel: botChannel(runtime),
    sideCaller: options.sideCaller ?? { complete: async () => undefined },
    timeZone: () => "UTC",
    timings: { handoffWaitMs: 20, idleMs: 30_000, pageGoneMs: 30_000 },
  });
  controllers.push(controller);
  return { runtime, bot, convId, opened, lines, controller };
}

describe("busy-work classifier, opening briefing, and closing missed-work check", () => {
  it("skips classifier while idle, answers status without submitting, aborts on cancel only after stopped, and falls back to steer on error", async () => {
    const sideRequests: SideCallRequest[] = [];
    let sideAnswer: () => Promise<string | undefined> = async () => "status";
    let releaseWork!: () => void;
    let modelCalls = 0;

    const { runtime, bot, convId, lines, controller } = await setup({
      sideCaller: {
        complete: async (req) => {
          sideRequests.push(req);
          return sideAnswer();
        },
      },
      respondWith: async (_ctx, request) => {
        modelCalls += 1;
        if (modelCalls === 1) {
          return fauxAssistantMessage([fauxText("Idle reply.")]);
        }
        const signal = request?.signal;
        await new Promise<void>((resolve) => {
          releaseWork = resolve;
          signal?.addEventListener("abort", () => resolve(), { once: true });
        });
        if (signal?.aborted) {
          return { ...fauxAssistantMessage([]), stopReason: "aborted" as const };
        }
        return fauxAssistantMessage([fauxText("Steered finish.")]);
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = lines[0]!;

    line.emit({ type: "heard", eventId: "h0", delta: "Check my inbox" });
    line.emit({ type: "needsWork", eventId: "n0", delegationId: "d0" });
    await until(
      () =>
        line.said.some((s) => s.text === "Idle reply.") && !runtime.isBusy(convId)
          ? true
          : undefined,
      "idle",
    );
    expect(sideRequests).toHaveLength(0);

    line.emit({ type: "heard", eventId: "h1", delta: "Run the long report" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "d1" });
    await until(() => (runtime.isBusy(convId) ? true : undefined), "busy");

    sideAnswer = async () => "status";
    line.emit({ type: "heard", eventId: "h2", delta: "How is it going?" });
    line.emit({ type: "needsWork", eventId: "n2", delegationId: "d2" });
    await until(
      () => (line.said.some((s) => s.text.includes("Still working")) ? true : undefined),
      "status answered from note",
    );
    expect(sideRequests).toHaveLength(1);
    expect((await runtime.readChat(convId)).queued).toEqual([]);

    sideAnswer = async () => {
      throw new Error("timeout");
    };
    line.emit({ type: "heard", eventId: "h3", delta: "Make it weekly" });
    line.emit({ type: "needsWork", eventId: "n3", delegationId: "d3" });
    await until(
      async () => ((await runtime.readChat(convId)).queued.length === 1 ? true : undefined),
      "fallback to steer on classifier error",
    );

    sideAnswer = async () => "cancel";
    line.emit({ type: "heard", eventId: "h4", delta: "Cancel that" });
    line.emit({ type: "needsWork", eventId: "n4", delegationId: "d4" });
    await until(
      () =>
        line.said.some((s) => s.text === "Okay, I've stopped working on that.") ? true : undefined,
      "cancel confirmed after really stopped",
    );
    expect(runtime.isBusy(convId)).toBe(false);
    releaseWork?.();
    unsub();
  });

  it("seeds opening briefing from tasks plugin public door on start, plain hello when empty, and never on redial", async () => {
    const emptyEnv = await setup();
    const unsubEmpty = emptyEnv.controller.subscribe(() => {});
    await emptyEnv.controller.startCall({ botId: emptyEnv.bot.id, offer: "v=0", userId: ownerId });
    expect(emptyEnv.opened[0]?.persona).toContain("plain, brief hello");
    expect(emptyEnv.opened[0]?.persona).not.toContain("## Waiting on the owner");
    await emptyEnv.controller.hangUp("owner_hangup");
    unsubEmpty();
    db.delete(bots).run();

    const env = await setup();
    const taskConv1 = await env.runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "Helper",
    });
    const taskConv2 = await env.runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "Helper",
    });
    db.insert(tasks)
      .values([
        {
          title: "Approve production deploy",
          status: "in_progress",
          botId: env.bot.id,
          conversationId: String(taskConv1),
          trouble: "Needs sign-off",
        },
        {
          title: "Q4 revenue summary",
          status: "in_progress",
          botId: env.bot.id,
          conversationId: String(taskConv2),
          result: "Summary complete",
        },
      ])
      .run();

    const unsub = env.controller.subscribe(() => {});
    const started = await env.controller.startCall({
      botId: env.bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    expect(env.opened[0]?.persona).toContain("## Waiting on the owner");
    expect(env.opened[0]?.persona).toContain("Task needs you: Approve production deploy");
    expect(env.opened[0]?.persona).toContain("New update: Q4 revenue summary");

    env.lines[0]!.emit({ type: "closed", eventId: "c1" });
    await env.controller.redialCall({ callId: started.callId, offer: "v=0\r\n2", userId: ownerId });
    expect(env.opened[1]?.persona).not.toContain("## Waiting on the owner");
    expect(env.opened[1]?.persona).toContain("Do not greet the owner again");
    unsub();
  });

  it("adds 'Not passed to the bot: ...' at hang-up only when unhanded owner words were a request for work", async () => {
    const missedEnv = await setup({
      sideCaller: {
        complete: async () =>
          JSON.stringify({ missed: true, request: "Send the Q4 deck to Priya tomorrow" }),
      },
    });
    const unsub1 = missedEnv.controller.subscribe(() => {});
    await missedEnv.controller.startCall({
      botId: missedEnv.bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    missedEnv.lines[0]!.emit({
      type: "heard",
      eventId: "h1",
      delta: "Send the Q4 deck to Priya tomorrow",
    });
    await missedEnv.controller.hangUp("owner_hangup");

    const chat1 = await missedEnv.runtime.readChat(missedEnv.convId);
    const post1 = chat1.messages.find((m) => m.posted && m.text.startsWith("**Call · "));
    expect(post1?.text).toContain("Not passed to the bot: Send the Q4 deck to Priya tomorrow");
    unsub1();
    db.delete(bots).run();

    const doubtEnv = await setup({
      sideCaller: {
        complete: async () => {
          throw new Error("model error");
        },
      },
    });
    const unsub2 = doubtEnv.controller.subscribe(() => {});
    await doubtEnv.controller.startCall({ botId: doubtEnv.bot.id, offer: "v=0", userId: ownerId });
    doubtEnv.lines[0]!.emit({ type: "heard", eventId: "h2", delta: "Thanks, talk later!" });
    await doubtEnv.controller.hangUp("owner_hangup");

    const chat2 = await doubtEnv.runtime.readChat(doubtEnv.convId);
    const post2 = chat2.messages.find((m) => m.posted && m.text.startsWith("**Call · "));
    expect(post2?.text).not.toContain("Not passed to the bot:");
    unsub2();
  });
});
