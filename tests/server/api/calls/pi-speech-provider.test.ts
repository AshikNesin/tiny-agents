import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { like } from "drizzle-orm";
import { Type } from "typebox";
import { users } from "@groot/core/database/schema";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { db, bots, kv, vaultItems } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { setVaultBackendsForTests } from "../../../../apps/web/src/server/api/vault/backends";
import { createLocalBackend } from "../../../../apps/web/src/server/api/vault/backends/local";
import { saveCallSettings } from "../../../../apps/web/src/core-plugins/calls/server/calls.settings";
import { CallController } from "../../../../apps/web/src/core-plugins/calls/server/call-controller";
import { createPiSpeechVoiceLine } from "../../../../apps/web/src/core-plugins/calls/server/pi-speech";
import {
  readPiSpeechServerRef,
  savePiSpeechServer,
} from "../../../../apps/web/src/core-plugins/calls/server/pi-speech-server";
import type { VoiceLine } from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";
import { ok } from "../../../../packages/agent/src/toolkits/result";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import { until } from "../../fixtures/until";
import { FAKE_TOKEN, FakePiSpeech } from "./fake-pi-speech";

const GREETING = "Hi, it's Atlas. How can I help?";
const PI_SPEECH_SETTINGS = {
  enabled: true,
  provider: "pi-speech" as const,
  providerId: null,
  voice: "supertonic-M2",
  speechEagerness: "medium" as const,
  thinkModel: "open_ai/gpt-5.4-mini",
  speechSpeed: 1.2 as const,
  dailyLimitUsd: 5,
  approveByVoice: true,
};

const openAiMustStayUnused: VoiceLine = {
  open: async () => {
    throw new Error("the OpenAI line must not be used while pi-speech is chosen");
  },
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let speech: FakePiSpeech;
let ownerId = 0;
const cleanups: (() => Promise<unknown>)[] = [];

beforeEach(async () => {
  ownerId =
    db.select({ id: users.id }).from(users).get()?.id ??
    db
      .insert(users)
      .values({ email: "pi-speech-owner@example.com", name: "Owner", password: "!", isAdmin: true })
      .returning({ id: users.id })
      .get().id;
  setVaultBackendsForTests(new Map([["local", createLocalBackend()]]));
  speech = await new FakePiSpeech().listen();
  saveCallSettings(PI_SPEECH_SETTINGS);
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  speech.close();
  setVaultBackendsForTests(undefined);
  db.delete(bots).run();
  db.delete(users).run();
  db.delete(vaultItems).run();
  db.delete(kv).where(like(kv.key, "CALLS:%")).run();
});

async function setup(options: Omit<Parameters<typeof openTestRuntime>[0], "storePath"> = {}) {
  const dir = await mkdtemp(join(tmpdir(), "tiny-agents-pi-speech-"));
  const runtime: AgentRuntime = await openTestRuntime({
    storePath: join(dir, "agent.db"),
    ...options,
  });
  const conversation = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "You are Atlas.",
    capabilities: { enabled: (options.capabilities ?? []).map((cap) => cap.id), permissions: {} },
  });
  const bot = db
    .insert(bots)
    .values({
      name: "Atlas",
      description: "Helper",
      systemPrompt: "You are Atlas.",
      modelId: null,
      conversationId: String(conversation),
      autonomy: "ask",
    })
    .returning()
    .get();
  const controller = new CallController({
    voiceLine: openAiMustStayUnused,
    piSpeechVoiceLine: createPiSpeechVoiceLine(),
    issueMediaTicket: () => "ticket-1",
    runtime,
    channel: botChannel(runtime),
    sideCaller: { complete: async () => undefined },
    timeZone: () => "UTC",
    timings: { idleMs: 60_000, pageGoneMs: 60_000, approvalQuietMs: 30, usageCheckMs: 20 },
  });
  cleanups.push(
    () => rm(dir, { recursive: true, force: true }),
    () => runtime.close(),
    () => controller.stop(),
  );
  const ownerMessages = async () =>
    (await runtime.readChat(conversation)).messages
      .filter((message) => message.role === "user")
      .map((message) => message.text);
  return { controller, runtime, conversation, botId: bot.id, ownerMessages };
}

async function onCall(env: Awaited<ReturnType<typeof setup>>) {
  await savePiSpeechServer({ url: speech.url, token: FAKE_TOKEN });
  const started = await env.controller.startCall({ botId: env.botId, userId: ownerId });
  const { media } = env.controller.mediaFor(ownerId, started.callId)!;
  const played: Buffer[] = [];
  const signals: string[] = [];
  media.onSignal((signal) => signals.push(signal));
  media.onAudio((chunk) => played.push(chunk));
  await until(() => speech.spoken().includes(GREETING), "the greeting is spoken");
  return { started, media, played, signals };
}

const greetingFinished = (signals: readonly string[]) =>
  until(() => signals.includes("agentAudioDone"), "the greeting finished playing");

describe("the pi-speech server setting", () => {
  it("saves only a real pi-speech server with a token it accepts, and keeps the token in the vault", async () => {
    await expect(savePiSpeechServer({ url: speech.url, token: "wrong" })).rejects.toMatchObject({
      message: "pi-speech rejected that token.",
    });
    await expect(
      savePiSpeechServer({ url: `${speech.url}/elsewhere`, token: FAKE_TOKEN }),
    ).rejects.toMatchObject({ message: "No pi-speech server answered at that address." });
    await expect(
      savePiSpeechServer({ url: "http://93.184.216.34:8790", token: FAKE_TOKEN }),
    ).rejects.toThrow("Use https for a server on the internet.");
    expect(readPiSpeechServerRef()).toBeNull();

    await savePiSpeechServer({ url: `${speech.url}/`, token: FAKE_TOKEN });
    await savePiSpeechServer({ url: speech.url, token: FAKE_TOKEN });
    expect(readPiSpeechServerRef()?.url).toBe(speech.url);
    const rows = db.select().from(vaultItems).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.hostsJson).toBe('["127.0.0.1"]');
    expect(JSON.stringify(db.select().from(kv).all())).not.toContain(FAKE_TOKEN);
  });
});

describe("voice calls on a pi-speech server", () => {
  it("explains a missing server, missing models and a changed token", async () => {
    const { controller, botId } = await setup();
    const call = () => controller.startCall({ botId, userId: ownerId });
    await expect(call()).rejects.toMatchObject({ code: "NO_ACCOUNT" });

    await savePiSpeechServer({ url: speech.url, token: FAKE_TOKEN });
    speech.ready = false;
    await expect(call()).rejects.toMatchObject({
      code: "PI_SPEECH_ERROR",
      message: expect.stringContaining("no speech models yet"),
    });

    speech.token = "rotated-token";
    await expect(call()).rejects.toMatchObject({ code: "ACCOUNT_LOCKED" });
    expect(controller.activeSummary()).toBeNull();
  });

  it("greets in the chosen voice, hands words to the bot and reads its first paragraph aloud", async () => {
    const env = await setup({
      respondWith: () =>
        fauxAssistantMessage([
          fauxText("It is **sunny** today. Take a hat!\n\n```\ntemp=31\n```\n\nMore below."),
        ]),
    });
    const { started, media, played, signals } = await onCall(env);
    expect(started).toMatchObject({ transport: "ws", ticket: "ticket-1", answer: "" });
    expect(speech.messages[0]).toEqual({ type: "config", voice: "supertonic-M2", speed: 1.2 });
    expect(speech.rooms[0]).toMatchObject({
      "x-participant-role": "owner",
      "x-room": expect.stringMatching(/^p2-[A-Za-z0-9_-]{3,160}$/),
    });
    await greetingFinished(signals);
    const playedMs = Buffer.concat(played).length / 2 / 24;
    expect(playedMs).toBeGreaterThan(38);
    expect(playedMs).toBeLessThan(41);

    media.sendAudio(Buffer.alloc(4_800));
    await until(() => speech.heard.length > 0, "the microphone audio arrives");
    const micMs = Buffer.concat(speech.heard).length / 2 / 16;
    expect(micMs).toBeGreaterThan(97);
    expect(micMs).toBeLessThanOrEqual(100);

    speech.hear("What is the weather?", "What is");
    await until(() => speech.spoken().at(-1) === "The details are in the chat.", "the answer ends");
    expect(speech.spoken().slice(1).join(" ")).toBe(
      "It is sunny today. Take a hat! The details are in the chat.",
    );
    expect(await env.ownerMessages()).toEqual(["What is the weather?"]);
    expect(speech.cancels()).toBe(0);
  });

  it("costs nothing, so a spent daily limit neither refuses nor ends the call", async () => {
    const day = new Date().toISOString().slice(0, 10);
    db.insert(kv)
      .values({
        key: "CALLS:daily-spend",
        value: JSON.stringify({ [day]: 9 }),
        expiresAt: null,
      })
      .run();
    const env = await setup();
    await onCall(env);
    await pause(80);
    expect(env.controller.snapshot()).toMatchObject({ status: "live", warning: null });
    expect(env.controller.spentTodayUsd()).toBe(9);
  });

  it("stops talking when the owner cuts in, and drops the rest of that reply", async () => {
    let replies = 0;
    const env = await setup({
      respondWith: () => {
        replies += 1;
        return fauxAssistantMessage([
          fauxText(replies === 1 ? "The first plan is long." : "Tomorrow is free."),
        ]);
      },
    });
    const { signals } = await onCall(env);
    await greetingFinished(signals);
    speech.speechMs = 20_000;
    speech.hear("Tell me the plan");
    await until(() => speech.spoken().includes("The first plan is long."), "the reply plays");
    await until(
      () => signals.filter((s) => s === "agentStartedSpeaking").length === 2,
      "the reply is heard",
    );

    speech.hear("the first plan is long", "first plan is long");
    speech.hear("mm-hm", "mm-hm");
    await pause(50);
    expect(speech.cancels()).toBe(0);
    expect(signals).not.toContain("userStartedSpeaking");

    speech.hear("What about tomorrow?", "what about");
    await until(() => speech.spoken().includes("Tomorrow is free."), "the new answer plays");
    expect(speech.cancels()).toBe(1);
    expect(signals).toContain("userStartedSpeaking");
    expect(await env.ownerMessages()).toEqual(["Tell me the plan", "What about tomorrow?"]);
  });

  it("never sends the bot its own words back, even when their start was misheard and cut it off", async () => {
    const env = await setup({
      respondWith: () => fauxAssistantMessage([fauxText("Take a hat and plenty of water.")]),
    });
    const { signals } = await onCall(env);
    await greetingFinished(signals);
    speech.speechMs = 20_000;
    speech.hear("What should I bring?");
    await until(
      () => signals.filter((s) => s === "agentStartedSpeaking").length === 2,
      "the reply is heard",
    );
    speech.hear("take a hat and plenty of water", "cake a cat");
    await until(() => speech.cancels() === 1, "the misheard start cuts the reply");
    await pause(50);
    expect(await env.ownerMessages()).toEqual(["What should I bring?"]);
  });

  it("goes quiet on 'hold on' without sending it to the bot", async () => {
    speech.speechMs = 20_000;
    const env = await setup({ respondWith: () => fauxAssistantMessage([fauxText("Sure.")]) });
    const { signals } = await onCall(env);
    await until(() => signals.includes("agentStartedSpeaking"), "the greeting is heard");
    speech.hear("Hold on.", "hold on");
    await until(() => speech.cancels() === 1, "the greeting is cut");
    await pause(50);
    expect(await env.ownerMessages()).toEqual([]);

    speech.hear("Book a table");
    await until(() => speech.spoken().includes("Sure."), "the next request is answered");
    expect(await env.ownerMessages()).toEqual(["Book a table"]);
  });

  it("refuses a yes said over the approval question, asks again, then takes a yes after it", async () => {
    const sent: string[] = [];
    const mail = defineToolkit({
      id: "self-improve",
      name: "Mail",
      description: "Mail",
      tools: [
        tool({
          name: "send_mail",
          label: "Sent mail",
          askLabel: "send mail",
          summary: "Send mail",
          description: "Send mail",
          parameters: Type.Object({ to: Type.String(), intent: Type.Optional(Type.String()) }),
          execute: async ({ to }) => {
            sent.push(to);
            return ok("sent");
          },
        }),
      ],
    });
    let turns = 0;
    const env = await setup({
      capabilities: [mail],
      respondWith: () => {
        turns += 1;
        if (turns > 1) return fauxAssistantMessage([fauxText("It is sent.")]);
        return {
          ...fauxAssistantMessage([
            fauxText("I will send it now."),
            fauxToolCall("send_mail", { to: "sam@private.test", intent: "Send the invoice" }),
          ]),
          stopReason: "toolUse" as const,
        };
      },
    });
    const { signals } = await onCall(env);
    await greetingFinished(signals);
    const question = "I need your approval to send mail: Send the invoice. Should I go ahead?";
    const asked = () => speech.spoken().filter((text) => text === question).length;
    speech.speechMs = 400;
    speech.hear("Send the invoice");
    await until(() => asked() === 1, "the approval is asked");
    expect(speech.spoken()).toContain("I will send it now.");
    await pause(900);

    speech.hear("yes", "yes");
    await until(() => asked() === 2, "the question is asked again");
    expect(env.runtime.pendingApprovals(env.conversation)).toBe(1);
    expect(sent).toEqual([]);

    await pause(1_100);
    speech.hear("yes");
    await until(() => sent.length === 1, "the mail is sent after a clean yes");
    expect(sent).toEqual(["sam@private.test"]);
  });

  it("asks the browser to reconnect when the server goes away, and says what was not heard", async () => {
    speech.speechMs = 20_000;
    const env = await setup();
    const { started } = await onCall(env);
    speech.dropRoom();
    await until(() => env.controller.snapshot()?.status === "redialing", "the call redials");
    await env.controller.redialCall({ callId: started.callId, userId: ownerId });
    expect(env.controller.snapshot()?.status).toBe("live");
    env.controller.mediaFor(ownerId, started.callId)!.media.onAudio(() => {});
    await until(() => speech.spoken().length === 2, "the cut greeting is said again");
    expect(speech.spoken()).toEqual([GREETING, GREETING]);
  });
});
