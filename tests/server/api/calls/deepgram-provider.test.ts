import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { like } from "drizzle-orm";
import { WebSocket } from "ws";
import { users } from "@groot/core/database/schema";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { db, bots, kv, vaultItems } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { setVaultBackendsForTests } from "../../../../apps/web/src/server/api/vault/backends";
import { createLocalBackend } from "../../../../apps/web/src/server/api/vault/backends/local";
import { resolveProviderSecret } from "../../../../apps/web/src/server/api/vault/vault.service";
import {
  readCallSettings,
  saveCallSettings,
  spentTodayUsd,
} from "../../../../apps/web/src/core-plugins/calls/server/calls.settings";
import { deepgram as deepgramProvider } from "../../../../apps/web/src/core-plugins/calls/server/providers/deepgram";
import {
  readDeepgramKeyRef,
  saveDeepgramKey,
  setDeepgramKeyVerifierForTests,
} from "../../../../apps/web/src/core-plugins/calls/server/providers/deepgram.key";
import { openai } from "../../../../apps/web/src/core-plugins/calls/server/providers/openai";
import { callCostUsd } from "../../../../apps/web/src/core-plugins/calls/server/voice-provider";
import { withLine } from "./fake-provider";
import { CallController } from "../../../../apps/web/src/core-plugins/calls/server/call-controller";
import {
  attachCallsWs,
  issueCallMediaTicket,
  resetCallMediaTicketsForTests,
} from "../../../../apps/web/src/core-plugins/calls/server/calls.ws";
import type {
  LineEvent,
  LineMedia,
  LineSignal,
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
import { until } from "../../fixtures/until";

class FakeRelayLine implements OpenLine {
  readonly sessionId: string;
  readonly answer = "";
  readonly transport = "ws" as const;
  readonly audio: Uint8Array[] = [];
  readonly said: { text: string; about?: string }[] = [];
  readonly #listeners = new Set<(event: LineEvent) => void>();
  readonly #audioListeners = new Set<(chunk: Buffer) => void>();
  readonly #signalListeners = new Set<(signal: LineSignal) => void>();
  readonly media: LineMedia;
  closed = false;
  readonly keepAwakeCalls: boolean[] = [];

  keepAwake(held: boolean): void {
    this.keepAwakeCalls.push(held);
  }

  constructor(sessionId: string) {
    this.sessionId = sessionId;
    this.media = {
      sendAudio: (chunk) => void this.audio.push(chunk),
      onAudio: (listener) => {
        this.#audioListeners.add(listener);
        return () => void this.#audioListeners.delete(listener);
      },
      onSignal: (listener) => {
        this.#signalListeners.add(listener);
        return () => void this.#signalListeners.delete(listener);
      },
    };
  }

  pushAudio(chunk: Buffer): void {
    for (const listener of [...this.#audioListeners]) listener(chunk);
  }

  pushSignal(signal: LineSignal): void {
    for (const listener of [...this.#signalListeners]) listener(signal);
  }

  emit(event: LineEvent): void {
    for (const listener of [...this.#listeners]) listener(event);
  }

  onEvent(listener: (event: LineEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  say(text: string, about?: string): void {
    this.said.push({ text, ...(about ? { about } : {}) });
  }

  note(): void {}

  direct(): void {}

  undelivered() {
    return [];
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

class FakeDeepgramLine implements VoiceLine {
  readonly opened: OpenVoiceLineInput[] = [];
  readonly lines: FakeRelayLine[] = [];

  async open(input: OpenVoiceLineInput): Promise<OpenLine> {
    this.opened.push(input);
    const line = new FakeRelayLine(`req_${this.lines.length + 1}`);
    this.lines.push(line);
    return line;
  }
}

class UnusedOpenAiLine implements VoiceLine {
  opened = 0;
  async open(): Promise<OpenLine> {
    this.opened += 1;
    throw new Error("the OpenAI line must not be used while Deepgram is chosen");
  }
}

const runtimes: AgentRuntime[] = [];
const controllers: CallController[] = [];
const directories: string[] = [];
const servers: Server[] = [];
let ownerId = 0;
let botId = "";

async function setup(
  now: () => number = () => Date.now(),
  respondWith?: Parameters<typeof openTestRuntime>[0]["respondWith"],
) {
  const dir = await mkdtemp(join(tmpdir(), "tiny-agents-deepgram-"));
  directories.push(dir);
  const runtime = await openTestRuntime({
    storePath: join(dir, "agent.db"),
    ...(respondWith ? { respondWith } : {}),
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
  botId = bot.id;
  const deepgram = new FakeDeepgramLine();
  const unusedOpenAi = new UnusedOpenAiLine();
  const controller = new CallController({
    providers: [withLine(openai(), unusedOpenAi), withLine(deepgramProvider(), deepgram)],
    issueMediaTicket: issueCallMediaTicket,
    runtime,
    channel: botChannel(runtime),
    sideCaller: { complete: async () => undefined },
    timeZone: () => "UTC",
    now,
    timings: { idleMs: 60_000, pageGoneMs: 60_000, handoffWaitMs: 20 },
  });
  controllers.push(controller);
  return { controller, deepgram, unusedOpenAi };
}

const DEEPGRAM_SETTINGS = {
  enabled: true,
  provider: "deepgram" as const,
  providerId: null,
  voice: "flux-kit-en",
  speechEagerness: "medium" as const,
  thinkModel: "open_ai/gpt-5.4-mini",
  speechSpeed: 1 as const,
  dailyLimitUsd: 5,
  approveByVoice: true,
};

beforeEach(async () => {
  const existing = db.select({ id: users.id }).from(users).all();
  ownerId =
    existing[0]?.id ??
    db
      .insert(users)
      .values({ email: "deepgram-owner@example.com", name: "Owner", password: "!", isAdmin: true })
      .returning({ id: users.id })
      .get().id;
  setVaultBackendsForTests(new Map([["local", createLocalBackend()]]));
  resetCallMediaTicketsForTests();
  setDeepgramKeyVerifierForTests(async () => undefined);
});

afterEach(async () => {
  for (const server of servers.splice(0)) server.close();
  await Promise.allSettled(controllers.splice(0).map((c) => c.stop()));
  await Promise.allSettled(runtimes.splice(0).map((r) => r.close()));
  for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true });
  setVaultBackendsForTests(undefined);
  setDeepgramKeyVerifierForTests(null);
  db.delete(bots).run();
  db.delete(users).run();
  db.delete(vaultItems).run();
  db.delete(kv).where(like(kv.key, "CALLS:%")).run();
});

describe("voice calls on the Deepgram provider", () => {
  it("migrates retired Deepgram thinkModel ids saved in kv to live catalog models on read", () => {
    for (const [retired, expected] of [
      ["open_ai/gpt-5-mini", "open_ai/gpt-5.4-mini"],
      ["open_ai/gpt-6-luna", "open_ai/gpt-5.4-mini"],
      ["anthropic/claude-3-5-haiku-latest", "anthropic/claude-haiku-4-5"],
      ["google/gemini-2.5-flash", "google/gemini-2.5-flash-lite"],
      ["unknown/old-model", "open_ai/gpt-5.4-mini"],
    ] as const) {
      db.insert(kv)
        .values({
          key: "CALLS:settings",
          value: JSON.stringify({ ...DEEPGRAM_SETTINGS, thinkModel: retired }),
          expiresAt: null,
        })
        .onConflictDoUpdate({
          target: kv.key,
          set: {
            value: JSON.stringify({ ...DEEPGRAM_SETTINGS, thinkModel: retired }),
            expiresAt: null,
          },
        })
        .run();
      expect(readCallSettings().thinkModel).toBe(expected);
    }
  });

  it("refuses to start without a saved Deepgram key, then stores a checked key in the vault", async () => {
    saveCallSettings(DEEPGRAM_SETTINGS);
    const { controller } = await setup();
    await expect(controller.startCall({ botId, userId: ownerId })).rejects.toMatchObject({
      code: "NO_ACCOUNT",
    });
    expect(() => saveCallSettings({ ...DEEPGRAM_SETTINGS, voice: "marin" })).toThrow(
      "Choose one of the voices for Deepgram Voice Agent.",
    );
    for (const thinkModel of ["nope", "open_ai/gpt-6-luna"]) {
      expect(() => saveCallSettings({ ...DEEPGRAM_SETTINGS, thinkModel })).toThrow(
        "Choose one of the Deepgram reasoning models.",
      );
    }

    await expect(saveDeepgramKey("short")).rejects.toMatchObject({
      message: "Enter a Deepgram API key.",
    });
    const ref = await saveDeepgramKey("  dg-live-key-9876  ");
    expect(ref.hint).toBe("dg-l…9876");
    expect(readDeepgramKeyRef()).toEqual(ref);
    const row = db.select().from(vaultItems).where(like(vaultItems.handle, ref.handle)).get();
    expect(row?.kind).toBe("api_key");
    expect(row?.hostsJson).toBe('["api.deepgram.com"]');
    expect(
      await resolveProviderSecret(ref.handle, { providerName: "x", host: "api.deepgram.com" }),
    ).toBe("dg-live-key-9876");

    await saveDeepgramKey("dg-live-key-1111");
    expect(db.select().from(vaultItems).all()).toHaveLength(1);
    expect(readDeepgramKeyRef()?.hint).toBe("dg-l…1111");
  });

  it("starts on the relay without an offer, issues a ticket, bills at the Deepgram rate, and cleans up on hang-up", async () => {
    let clock = Date.parse("2026-12-27T12:00:00.000Z");
    saveCallSettings(DEEPGRAM_SETTINGS);
    await saveDeepgramKey("dg-live-key-9876");
    const { controller, deepgram, unusedOpenAi } = await setup(() => clock);

    const started = await controller.startCall({ botId, userId: ownerId });
    expect(unusedOpenAi.opened).toBe(0);
    expect(deepgram.opened).toHaveLength(1);
    expect(deepgram.opened[0]).toMatchObject({
      voice: "flux-kit-en",
      thinkModel: "open_ai/gpt-5.4-mini",
      apiKey: "dg-live-key-9876",
    });
    expect(deepgram.opened[0]?.offer).toBeUndefined();
    expect(deepgram.opened[0]?.greeting).toMatch(/^Hi, it's Atlas\./);
    expect(started).toMatchObject({ transport: "ws", answer: "", botName: "Atlas" });
    expect(started.ticket).toEqual(expect.any(String));

    const media = controller.mediaFor(ownerId, started.callId);
    expect(media?.provider).toBe("deepgram");
    expect(media?.media).toBe(deepgram.lines[0]!.media);
    expect(controller.mediaFor(ownerId + 1, started.callId)).toBeNull();
    expect(controller.activeSummary()).toMatchObject({ transport: "ws", callId: started.callId });

    clock += 60_000;
    expect(controller.spentTodayUsd()).toBeCloseTo(0.075, 6);
    expect(callCostUsd(deepgramProvider().rates, 60, 120)).toBeCloseTo(0.075, 6);
    expect(openai().rates.standbyPerSecond).toBeCloseTo(0.02 / 60, 10);

    await controller.hangUp("owner_hangup", started.callId);
    expect(deepgram.lines[0]!.closed).toBe(true);
    expect(controller.mediaFor(ownerId, started.callId)).toBeNull();
    expect(spentTodayUsd("UTC", clock)).toBeCloseTo(0.075, 6);
    expect(readCallSettings().provider).toBe("deepgram");
  });

  it("holds the line awake while the bot works, releases it after, and wakes a sleeping line when work starts", async () => {
    const finishRuns: ((value: ReturnType<typeof fauxAssistantMessage>) => void)[] = [];
    const { controller, deepgram } = await setup(
      () => Date.now(),
      () => new Promise((resolve) => finishRuns.push(resolve)),
    );
    saveCallSettings(DEEPGRAM_SETTINGS);
    await saveDeepgramKey("dg-live-key-9876");
    const started = await controller.startCall({ botId, userId: ownerId });
    const line = deepgram.lines[0]!;
    expect(line.keepAwakeCalls.at(-1)).toBe(false);

    line.emit({ type: "heard", eventId: "h1", delta: "Add a task" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "fc_1" });
    await until(
      () => line.keepAwakeCalls.at(-1) === true,
      "the line is held awake while the bot works",
    );
    expect(controller.snapshot()?.status).toBe("live");

    finishRuns[0]!(fauxAssistantMessage([fauxText("Task created.")]));
    await until(
      () => line.keepAwakeCalls.at(-1) === false,
      "the line is released once the bot is idle",
    );
    expect(controller.snapshot()?.status).toBe("live");

    line.emit({ type: "asleep", eventId: "a1" });
    expect(controller.snapshot()?.status).toBe("asleep");
    line.emit({ type: "heard", eventId: "h2", delta: "Add another task" });
    line.emit({ type: "needsWork", eventId: "n2", delegationId: "fc_2" });
    await until(
      () => line.keepAwakeCalls.at(-1) === true,
      "work on a sleeping line holds it awake",
    );
    expect(controller.snapshot()?.status).toBe("redialing");
    expect(deepgram.opened).toHaveLength(1);
    await controller.redialCall({ callId: started.callId, userId: ownerId });
    expect(deepgram.opened).toHaveLength(2);
    expect(controller.snapshot()?.status).toBe("live");
    for (const finish of finishRuns)
      finish(fauxAssistantMessage([fauxText("Second task created.")]));
    await controller.hangUp("owner_hangup");
  });

  it("relays browser audio to Deepgram and Deepgram audio back over the ticketed WebSocket", async () => {
    saveCallSettings(DEEPGRAM_SETTINGS);
    await saveDeepgramKey("dg-live-key-9876");
    const { controller, deepgram } = await setup();
    const started = await controller.startCall({ botId, userId: ownerId });
    const server = createServer();
    servers.push(server);
    const relay = attachCallsWs(
      server,
      (userId, callId) => controller.mediaFor(userId, callId),
      () => true,
    );
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    const base = `ws://127.0.0.1:${port}/api/v1/calls/ws`;

    const bad = new WebSocket(`${base}?ticket=forged`);
    const [, badRes] = await once(bad, "unexpected-response");
    expect((badRes as { statusCode: number }).statusCode).toBe(401);

    const ticket = issueCallMediaTicket({ userId: ownerId, callId: started.callId });
    const client = new WebSocket(`${base}?ticket=${ticket}`);
    const received: { data: string | Buffer; binary: boolean }[] = [];
    client.on("message", (data, isBinary) =>
      received.push({ data: isBinary ? (data as Buffer) : String(data), binary: isBinary }),
    );
    await once(client, "open");
    await new Promise((resolve) => setTimeout(resolve, 10));
    client.send(Buffer.from([1, 2, 3, 4]));
    deepgram.lines[0]!.pushSignal("userStartedSpeaking");
    deepgram.lines[0]!.pushAudio(Buffer.from([9, 8]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect([...deepgram.lines[0]!.audio]).toEqual([Buffer.from([1, 2, 3, 4])]);
    expect(received).toEqual([
      { data: '{"type":"ready"}', binary: false },
      { data: '{"type":"userStartedSpeaking"}', binary: false },
      { data: Buffer.from([9, 8]), binary: true },
    ]);

    const replay = new WebSocket(`${base}?ticket=${ticket}`);
    const [, replayRes] = await once(replay, "unexpected-response");
    expect((replayRes as { statusCode: number }).statusCode).toBe(401);

    client.close();
    relay.close();
    expect(controller.mediaFor(ownerId, started.callId)).not.toBeNull();
  });
});
