import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { users } from "@groot/core/database/schema";
import { until } from "../../fixtures/until";
import { db, bots, kv, providers, vaultItems } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { openai } from "../../../../apps/web/src/core-plugins/calls/server/providers/openai";
import { withLine } from "./fake-provider";
import { saveCallSettings } from "../../../../apps/web/src/core-plugins/calls/server/calls.settings";
import { CallController } from "../../../../apps/web/src/core-plugins/calls/server/call-controller";
import type {
  LineEvent,
  OpenLine,
  OpenVoiceLineInput,
  PendingSpeech,
  VoiceLine,
} from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import type { CallStreamEvent } from "../../../../apps/web/src/core-plugins/calls/contract";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  fauxAssistantMessage,
  fauxText,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";

class TrackedFakeLine implements OpenLine {
  readonly sessionId: string;
  readonly answer: string;
  readonly transport = "webrtc" as const;
  readonly said: { text: string; about?: string; delivered: boolean }[] = [];
  readonly noted: { text: string; about?: string }[] = [];
  closed = false;
  readonly #listeners = new Set<(event: LineEvent) => void>();

  constructor(sessionId: string) {
    this.sessionId = sessionId;
    this.answer = `v=0\r\nanswer-${sessionId}`;
  }

  onEvent(listener: (event: LineEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  emit(event: LineEvent): void {
    for (const listener of [...this.#listeners]) listener(event);
  }

  say(text: string, about?: string): void {
    this.said.push({ text, ...(about ? { about } : {}), delivered: false });
  }

  acknowledge(index: number): void {
    const entry = this.said[index];
    if (entry) entry.delivered = true;
  }

  note(text: string, about?: string): void {
    this.noted.push({ text, ...(about ? { about } : {}) });
  }

  direct(): void {}

  undelivered(): readonly PendingSpeech[] {
    return this.said
      .filter((entry) => !entry.delivered)
      .map((entry) => ({ text: entry.text, ...(entry.about ? { about: entry.about } : {}) }));
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

class ScriptedVoiceLine implements VoiceLine {
  readonly opened: OpenVoiceLineInput[] = [];
  readonly lines: TrackedFakeLine[] = [];
  nextOpen?: (input: OpenVoiceLineInput, index: number) => Promise<TrackedFakeLine>;

  async open(input: OpenVoiceLineInput): Promise<OpenLine> {
    this.opened.push(input);
    const index = this.opened.length;
    if (this.nextOpen) {
      const custom = await this.nextOpen(input, index);
      this.lines.push(custom);
      return custom;
    }
    const line = new TrackedFakeLine(`sess_${index}`);
    this.lines.push(line);
    return line;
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
      .values({ email: "redial-owner@example.com", name: "Owner", password: "!", isAdmin: true })
      .returning({ id: users.id })
      .get().id;
  const item = db
    .insert(vaultItems)
    .values({
      handle: `openai-redial-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      kind: "api_key",
      backend: "local",
      externalId: "ext-redial",
      label: "OpenAI",
    })
    .returning({ id: vaultItems.id })
    .get();
  const provider = db
    .insert(providers)
    .values({
      name: "OpenAI Redial",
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
  db.delete(bots).run();
  db.delete(providers).run();
  db.delete(vaultItems).run();
  db.delete(kv).where(like(kv.key, "CALLS:%")).run();
});

async function setup(
  options: {
    now?: () => number;
    timings?: ConstructorParameters<typeof CallController>[0]["timings"];
    respondWith?: Parameters<typeof openTestRuntime>[0]["respondWith"];
  } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "tiny-agents-redial-"));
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
  const voiceLine = new ScriptedVoiceLine();
  const controller = new CallController({
    providers: [withLine(openai({ resolveKey: async () => "sk-fake" }), voiceLine)],
    runtime,
    channel: botChannel(runtime),
    sideCaller: { complete: async () => undefined },
    timeZone: () => "UTC",
    ...(options.now ? { now: options.now } : {}),
    timings: {
      handoffWaitMs: 20,
      idleMs: 30_000,
      pageGoneMs: 30_000,
      redialWindowMs: 10_000,
      maxRedialAttempts: 3,
      ...options.timings,
    },
  });
  controllers.push(controller);
  return { runtime, bot, convId, voiceLine, controller };
}

describe("voice call redial and standby", () => {
  it("redials on dropped line, replays only undelivered speech, carries transcript and cumulative active+standby cost, and instructs not to greet again", async () => {
    let clock = Date.parse("2026-12-26T12:00:00.000Z");
    const { runtime, bot, convId, voiceLine, controller } = await setup({
      now: () => clock,
      respondWith: () => fauxAssistantMessage([fauxText("Deploy succeeded.")]),
    });
    const events: CallStreamEvent[] = [];
    const unsub = controller.subscribe((event) => events.push(event));

    const started = await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line1 = voiceLine.lines[0]!;
    line1.emit({ type: "heard", eventId: "h1", delta: "Check deploy" });
    line1.emit({ type: "said", eventId: "s1", delta: "Let me check." });

    line1.say("Already heard by owner.", "del_0");
    line1.acknowledge(0);
    line1.say("Missed before drop.", "del_1");

    clock += 60_000;
    line1.emit({ type: "asleep", eventId: "as1" });
    expect(controller.snapshot()?.status).toBe("asleep");

    clock += 120_000;
    line1.emit({ type: "closed", eventId: "cl1", reason: "max_duration" });
    expect(controller.snapshot()?.status).toBe("redialing");
    expect(
      events.some(
        (e) => e.type === "redial" && e.callId === started.callId && e.reason === "limit",
      ),
    ).toBe(true);

    const redialed = await controller.redialCall({
      callId: started.callId,
      offer: "v=0\r\nredial-offer",
      userId: ownerId,
    });
    expect(redialed.answer).toBe("v=0\r\nanswer-sess_2");
    expect(line1.closed).toBe(true);
    expect(controller.snapshot()?.status).toBe("live");

    const seed2 = voiceLine.opened[1]!;
    expect(seed2.persona).toContain("Do not greet the owner again");
    expect(seed2.history).toEqual([
      { role: "user", text: "Check deploy" },
      { role: "assistant", text: "Let me check." },
    ]);
    expect(seed2.openingDirective).toContain("Missed before drop.");
    expect(seed2.openingDirective).not.toContain("Already heard by owner.");

    clock += 60_000;
    expect(controller.spentTodayUsd()).toBe(0.14);

    await runtime.submit(convId, { requestId: "post-redial", text: "Check again" });
    await until(
      () =>
        voiceLine.lines[1]!.said.some((s) => s.text === "Deploy succeeded.") ? true : undefined,
      "work still flows after redial",
    );
    unsub();
  });

  it("drops quiet notes while asleep, triggers wake redial when something must be said, and cancels wake redial without doubling if owner wakes first", async () => {
    const { runtime, bot, voiceLine, controller } = await setup();
    const events: CallStreamEvent[] = [];
    const unsub = controller.subscribe((event) => events.push(event));

    const started = await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line1 = voiceLine.lines[0]!;
    line1.emit({ type: "asleep", eventId: "a1" });
    expect(controller.snapshot()?.status).toBe("asleep");

    await botChannel(runtime).post({
      botId: bot.id,
      requestId: "task:wake:1",
      text: "Your report is ready.",
      context: "Task done",
    });

    await until(
      () => (events.some((e) => e.type === "redial" && e.reason === "wake") ? true : undefined),
      "wake redial requested",
    );
    expect(line1.said).toEqual([]);

    line1.emit({ type: "awake", eventId: "w1" });
    expect(controller.snapshot()?.status).toBe("live");
    expect(line1.said.map((s) => s.text)).toEqual(["Your report is ready."]);

    line1.emit({ type: "asleep", eventId: "a2" });
    await botChannel(runtime).post({
      botId: bot.id,
      requestId: "task:wake:2",
      text: "Backup finished.",
      context: "Task done",
    });
    await until(() => (controller.snapshot()?.status === "redialing" ? true : undefined), "wake 2");

    await controller.redialCall({ callId: started.callId, offer: "v=0\r\nwake", userId: ownerId });
    expect(voiceLine.opened[1]?.openingDirective).toContain("Backup finished.");
    expect(line1.closed).toBe(true);
    unsub();
  });

  it("hang-up wins every race during redial and closes any late-arriving new session", async () => {
    const { bot, voiceLine, controller } = await setup();
    const unsub = controller.subscribe(() => {});
    const started = await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line1 = voiceLine.lines[0]!;

    let releaseSecond: ((line: TrackedFakeLine) => void) | undefined;
    const lateLine = new TrackedFakeLine("sess_late");
    voiceLine.nextOpen = () =>
      new Promise<TrackedFakeLine>((resolve) => {
        releaseSecond = resolve;
      });

    line1.emit({ type: "closed", eventId: "c1" });
    const redialPromise = controller.redialCall({
      callId: started.callId,
      offer: "v=0\r\nlate",
      userId: ownerId,
    });
    await until(() => (releaseSecond !== undefined ? true : undefined), "redial awaiting open");

    await controller.hangUp("owner_hangup");
    releaseSecond?.(lateLine);

    await expect(redialPromise).rejects.toThrow();
    expect(lateLine.closed).toBe(true);
    expect(controller.activeSummary()).toBeNull();
    unsub();
  });

  it("closes a superseded redial session when a newer redial arrives", async () => {
    const { bot, voiceLine, controller } = await setup();
    const unsub = controller.subscribe(() => {});
    const started = await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line1 = voiceLine.lines[0]!;

    let releaseFirst: ((line: TrackedFakeLine) => void) | undefined;
    const staleLine = new TrackedFakeLine("sess_stale");
    const winnerLine = new TrackedFakeLine("sess_winner");
    let openCalls = 0;
    voiceLine.nextOpen = () => {
      openCalls += 1;
      if (openCalls === 1) {
        return new Promise<TrackedFakeLine>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return Promise.resolve(winnerLine);
    };

    line1.emit({ type: "closed", eventId: "c1" });
    const firstRedial = controller.redialCall({
      callId: started.callId,
      offer: "v=0\r\nfirst",
      userId: ownerId,
    });
    await until(() => (releaseFirst !== undefined ? true : undefined), "first redial in flight");

    const secondRedial = await controller.redialCall({
      callId: started.callId,
      offer: "v=0\r\nsecond",
      userId: ownerId,
    });
    expect(secondRedial.answer).toBe("v=0\r\nanswer-sess_winner");

    releaseFirst?.(staleLine);
    await expect(firstRedial).rejects.toThrow();
    expect(staleLine.closed).toBe(true);
    expect(winnerLine.closed).toBe(false);
    unsub();
  });

  it("ends the call truthfully as redial_failed after bounded retries, and still applies idle hang-up while asleep", async () => {
    const env1 = await setup({ timings: { maxRedialAttempts: 2, redialWindowMs: 5_000 } });
    const events1: CallStreamEvent[] = [];
    const unsub1 = env1.controller.subscribe((event) => events1.push(event));
    const started = await env1.controller.startCall({
      botId: env1.bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    env1.voiceLine.nextOpen = async () => {
      throw new Error("OpenAI unavailable");
    };
    env1.voiceLine.lines[0]!.emit({ type: "closed", eventId: "drop1" });

    await expect(
      env1.controller.redialCall({ callId: started.callId, offer: "v=0", userId: ownerId }),
    ).rejects.toThrow();
    expect(env1.controller.activeSummary()).not.toBeNull();

    await expect(
      env1.controller.redialCall({ callId: started.callId, offer: "v=0", userId: ownerId }),
    ).rejects.toThrow();
    expect(env1.controller.activeSummary()).toBeNull();
    expect(events1.some((e) => e.type === "ended" && e.reason === "redial_failed")).toBe(true);
    unsub1();
    db.delete(bots).run();

    const env2 = await setup({ timings: { idleMs: 60 } });
    const events2: CallStreamEvent[] = [];
    const unsub2 = env2.controller.subscribe((event) => events2.push(event));
    await env2.controller.startCall({ botId: env2.bot.id, offer: "v=0", userId: ownerId });
    env2.voiceLine.lines[0]!.emit({ type: "asleep", eventId: "sleep1" });
    await until(() => (env2.controller.activeSummary() === null ? true : undefined), "asleep idle");
    expect(events2.some((e) => e.type === "ended" && e.reason === "idle")).toBe(true);
    unsub2();
  });
});
