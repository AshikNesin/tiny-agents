import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { like } from "drizzle-orm";
import { Type } from "typebox";
import { users } from "@groot/core/database/schema";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { db, bots, kv } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { saveCallSettings } from "../../../../apps/web/src/core-plugins/calls/server/calls.settings";
import { CallController } from "../../../../apps/web/src/core-plugins/calls/server/call-controller";
import { createLocalVoiceLine } from "../../../../apps/web/src/core-plugins/calls/server/local-voice";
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
import { FakeLocalVoice } from "./fake-local-voice";

const GREETING = "Hi, it's Atlas. How can I help?";
const LOCAL_SETTINGS = {
  enabled: true,
  provider: "local" as const,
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
    throw new Error("the OpenAI line must not be used while local speech is chosen");
  },
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let speech: FakeLocalVoice;
let ownerId = 0;
const cleanups: (() => Promise<unknown>)[] = [];

beforeEach(async () => {
  ownerId =
    db.select({ id: users.id }).from(users).get()?.id ??
    db
      .insert(users)
      .values({
        email: "local-voice-owner@example.com",
        name: "Owner",
        password: "!",
        isAdmin: true,
      })
      .returning({ id: users.id })
      .get().id;
  speech = new FakeLocalVoice();
  saveCallSettings(LOCAL_SETTINGS);
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  db.delete(bots).run();
  db.delete(users).run();
  db.delete(kv).where(like(kv.key, "CALLS:%")).run();
});

async function setup(options: Omit<Parameters<typeof openTestRuntime>[0], "storePath"> = {}) {
  const dir = await mkdtemp(join(tmpdir(), "tiny-agents-local-voice-"));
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
    localVoiceLine: createLocalVoiceLine({ engine: speech }),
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

describe("voice calls on this server's own speech models", () => {
  it("refuses a call without models, and says why models could not start", async () => {
    const { controller, botId } = await setup();
    const call = () => controller.startCall({ botId, userId: ownerId });
    speech.modelsReady = false;
    await expect(call()).rejects.toMatchObject({
      code: "NO_ACCOUNT",
      message: "Download the speech models in Settings → Features before starting a call.",
    });

    speech.modelsReady = true;
    speech.failToOpen = "out of memory";
    await expect(call()).rejects.toMatchObject({
      code: "LOCAL_VOICE_ERROR",
      message: "The speech models could not start: out of memory",
    });
    expect(speech.openEarsCount).toBe(0);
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
    expect(speech.said[0]).toEqual({ text: GREETING, voice: "supertonic-M2", speed: 1.2 });
    await greetingFinished(signals);
    const playedMs = Buffer.concat(played).length / 2 / 24;
    expect(playedMs).toBeGreaterThan(38);
    expect(playedMs).toBeLessThan(41);

    await speech.hear(media, "What is the weather?");
    await until(() => speech.spoken().at(-1) === "The details are in the chat.", "the answer ends");
    expect(speech.spoken().slice(1).join(" ")).toBe(
      "It is sunny today. Take a hat! The details are in the chat.",
    );
    expect(await env.ownerMessages()).toEqual(["What is the weather?"]);

    await env.controller.hangUp("owner_hangup");
    await until(() => speech.openEarsCount === 0, "the models are released");
  });

  it("tells the owner when a reply could not be spoken or their words not understood", async () => {
    const env = await setup({ respondWith: () => fauxAssistantMessage([fauxText("Sure.")]) });
    const { media, signals } = await onCall(env);
    await greetingFinished(signals);
    const errors: string[] = [];
    env.controller.subscribe((event) => {
      if (event.type === "warning") errors.push(event.message);
    });
    speech.failToHear = "decoder failed";
    await speech.hear(media, "lost words");
    await until(() => errors.length === 1, "the hearing problem is shown");
    expect(await env.ownerMessages()).toEqual([]);

    speech.failToHear = "";
    speech.failToSpeak = "vocoder failed";
    await speech.hear(media, "Book a table");
    await until(() => errors.length === 2, "the speaking problem is shown");
    expect(errors).toEqual([
      expect.stringContaining("could not make out what you said: decoder failed"),
      expect.stringContaining("could not say a reply: vocoder failed"),
    ]);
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
    const { media, signals } = await onCall(env);
    await greetingFinished(signals);
    speech.speechMs = 20_000;
    await speech.hear(media, "Tell me the plan");
    await until(() => speech.spoken().includes("The first plan is long."), "the reply plays");
    await until(
      () => signals.filter((s) => s === "agentStartedSpeaking").length === 2,
      "the reply is heard",
    );

    await speech.hear(media, "the first plan is long", "first plan is long");
    await speech.hear(media, "mm-hm", "mm-hm");
    await pause(50);
    expect(signals).not.toContain("userStartedSpeaking");

    await speech.hear(media, "What about tomorrow?", "what about");
    await until(() => speech.spoken().includes("Tomorrow is free."), "the new answer plays");
    expect(signals.filter((s) => s === "userStartedSpeaking").length).toBe(1);
    expect(signals).toContain("userStartedSpeaking");
    expect(await env.ownerMessages()).toEqual(["Tell me the plan", "What about tomorrow?"]);
  });

  it("picks its sentence up again, once, when what stopped it was its own misheard voice", async () => {
    const env = await setup({
      respondWith: () => fauxAssistantMessage([fauxText("Take a hat and plenty of water.")]),
    });
    const { media, signals } = await onCall(env);
    await greetingFinished(signals);
    speech.speechMs = 20_000;
    await speech.hear(media, "What should I bring?");
    const replies = () => speech.spoken().filter((t) => t === "Take a hat and plenty of water.");
    const starts = () => signals.filter((s) => s === "agentStartedSpeaking").length;
    await until(() => starts() === 2, "the reply is heard");

    await speech.hear(media, "take a hat and plenty of water", "bacon land");
    await until(() => starts() === 3, "the reply is said again");
    expect(replies()).toHaveLength(2);
    await speech.hear(media, "take a hat and plenty of water", "bacon land");
    await pause(50);
    expect(signals.filter((s) => s === "userStartedSpeaking").length).toBe(1);
    expect(replies()).toHaveLength(2);
    expect(await env.ownerMessages()).toEqual(["What should I bring?"]);
  });

  it("goes quiet on 'hold on' without sending it to the bot", async () => {
    speech.speechMs = 20_000;
    const env = await setup({ respondWith: () => fauxAssistantMessage([fauxText("Sure.")]) });
    const { media, signals } = await onCall(env);
    await until(() => signals.includes("agentStartedSpeaking"), "the greeting is heard");
    await speech.hear(media, "Hold on.", "hold on");
    await until(
      () => signals.filter((s) => s === "userStartedSpeaking").length === 1,
      "the greeting is cut",
    );
    await pause(50);
    expect(await env.ownerMessages()).toEqual([]);

    await speech.hear(media, "Book a table");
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
    const { media, signals } = await onCall(env);
    await greetingFinished(signals);
    const question = "I need your approval to send mail: Send the invoice. Should I go ahead?";
    const asked = () => speech.spoken().filter((text) => text === question).length;
    speech.speechMs = 400;
    await speech.hear(media, "Send the invoice");
    await until(() => asked() === 1, "the approval is asked");
    expect(speech.spoken()).toContain("I will send it now.");
    await pause(900);

    await speech.hear(media, "yes", "yes");
    await until(() => asked() === 2, "the question is asked again");
    expect(env.runtime.pendingApprovals(env.conversation)).toBe(1);
    expect(sent).toEqual([]);

    await pause(1_100);
    await speech.hear(media, "yes");
    await until(() => sent.length === 1, "the mail is sent after a clean yes");
    expect(sent).toEqual(["sam@private.test"]);
  });
});
