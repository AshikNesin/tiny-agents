import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import { addLogForwarder, type LogRecord } from "@groot/core/logger";
import { Type } from "typebox";
import { eq, like, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { until } from "../../fixtures/until";
import { db, botGuests, bots, kv, providers, vaultItems } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { publishBotChatEvent } from "../../../../apps/web/src/server/api/bots/bots.events";
import { isBotWatched } from "../../../../apps/web/src/server/api/bots/bots.viewers";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import { revokeLiveAccess } from "../../../../apps/web/src/server/api/people/live-access";
import { openai } from "../../../../apps/web/src/core-plugins/calls/server/providers/openai";
import { withLine } from "./fake-provider";
import {
  saveCallSettings,
  spentTodayUsd,
} from "../../../../apps/web/src/core-plugins/calls/server/calls.settings";
import {
  createCallRecord,
  markCallLive,
  saveCallUsage,
} from "../../../../apps/web/src/core-plugins/calls/server/calls.store";
import { CallController } from "../../../../apps/web/src/core-plugins/calls/server/call-controller";
import type {
  LineEvent,
  OpenLine,
  OpenVoiceLineInput,
  VoiceLine,
} from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import type { CallStreamEvent } from "../../../../apps/web/src/core-plugins/calls/contract";
import { secretRedactor } from "../../../../packages/agent/src/redact";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";
import { ok } from "../../../../packages/agent/src/toolkits/result";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import { upsertMemoryPage } from "../../../../apps/web/src/core-plugins/memory/server/memories.pages";
import { sortRecord } from "../../../../apps/web/src/core-plugins/self-heal/server/self-heal.catch";
import { users } from "@groot/core/database/schema";

class FakeOpenLine implements OpenLine {
  readonly sessionId: string;
  readonly answer = "v=0\r\nfake-answer";
  readonly transport = "webrtc" as const;
  readonly said: { text: string; about?: string }[] = [];
  readonly noted: { text: string; about?: string }[] = [];
  readonly directed: string[] = [];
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

  direct(text: string): void {
    this.directed.push(text);
  }

  undelivered() {
    return [];
  }

  async close(): Promise<void> {
    this.closed = true;
  }
}

class FakeVoiceLine implements VoiceLine {
  readonly opened: OpenVoiceLineInput[] = [];
  readonly lines: FakeOpenLine[] = [];
  readonly closedSessions: string[] = [];

  async open(input: OpenVoiceLineInput): Promise<OpenLine> {
    this.opened.push(input);
    const line = new FakeOpenLine(`sess_${this.lines.length + 1}`);
    this.lines.push(line);
    return line;
  }

  async closeSession(sessionId: string): Promise<void> {
    this.closedSessions.push(sessionId);
  }
}

const runtimes: AgentRuntime[] = [];
const controllers: CallController[] = [];
const directories: string[] = [];
let ownerId = 1;
let guestId = 2;
let openAiProviderId = "";

function seedOwnerAndAccount(): string {
  const existing = db.select().from(users).all();
  if (existing.length === 0) {
    const owner = db
      .insert(users)
      .values({ email: "calls-owner@example.com", name: "Owner", password: "!", isAdmin: true })
      .returning({ id: users.id })
      .get();
    ownerId = owner.id;
    const guest = db
      .insert(users)
      .values({ email: "calls-guest@example.com", name: "Guest", password: "!", isAdmin: false })
      .returning({ id: users.id })
      .get();
    guestId = guest.id;
  } else {
    ownerId = existing[0]!.id;
    guestId =
      existing[1]?.id ??
      db
        .insert(users)
        .values({
          email: `calls-guest-${Date.now()}@example.com`,
          name: "Guest",
          password: "!",
          isAdmin: false,
        })
        .returning({ id: users.id })
        .get().id;
  }
  const item = db
    .insert(vaultItems)
    .values({
      handle: `openai-key-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      kind: "api_key",
      backend: "local",
      externalId: "ext-1",
      label: "OpenAI",
    })
    .returning({ id: vaultItems.id })
    .get();
  const provider = db
    .insert(providers)
    .values({
      name: "OpenAI Main",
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
  return provider.id;
}

async function setupEnv(
  options: {
    respondWith?: (
      context: PiContext,
    ) => Promise<ReturnType<typeof fauxAssistantMessage>> | ReturnType<typeof fauxAssistantMessage>;
    capabilities?: Parameters<typeof openTestRuntime>[0]["capabilities"];
    timings?: ConstructorParameters<typeof CallController>[0]["timings"];
    now?: () => number;
    memoryEnabled?: boolean;
    shared?: boolean;
    sideCaller?: SideCaller;
    realSideCaller?: boolean;
  } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "tiny-agents-calls-"));
  directories.push(dir);
  let controllerRef: CallController | undefined;
  const runtime = await openTestRuntime({
    storePath: join(dir, "agent.db"),
    hooks: () => [
      {
        id: "calls",
        beforeModel: (request) => controllerRef?.beforeModel(request),
      },
    ],
    ...(options.respondWith ? { respondWith: options.respondWith } : {}),
    ...(options.capabilities ? { capabilities: options.capabilities } : {}),
  });
  runtimes.push(runtime);
  const convId = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "You are Atlas, a concise assistant.",
    capabilities: {
      enabled: ["questions", ...(options.capabilities ?? []).map((cap) => cap.id)],
      permissions: {},
    },
  });
  const bot = db
    .insert(bots)
    .values({
      name: "Atlas",
      description: "Helps with projects",
      systemPrompt: "You are Atlas, a concise assistant.",
      modelId: null,
      conversationId: String(convId),
      memoryEnabled: options.memoryEnabled ?? false,
    })
    .returning()
    .get();
  if (options.shared) {
    db.insert(botGuests).values({ botId: bot.id, userId: guestId }).run();
  }
  const voiceLine = new FakeVoiceLine();
  const controller = new CallController({
    providers: [withLine(openai({ resolveKey: async () => "sk-fake-openai-key" }), voiceLine)],
    runtime,
    channel: botChannel(runtime),
    ...(options.realSideCaller
      ? {}
      : { sideCaller: options.sideCaller ?? { complete: async () => undefined } }),
    timeZone: () => "UTC",
    ...(options.now ? { now: options.now } : {}),
    timings: {
      handoffWaitMs: 30,
      progressThrottleMs: 100,
      statusNoteMs: 80,
      idleMs: 30_000,
      pageGoneMs: 30_000,
      dailyWarningLeadMs: 40,
      usageCheckMs: 50,
      ...options.timings,
    },
  });
  controllerRef = controller;
  controllers.push(controller);
  return { runtime, bot, convId, voiceLine, controller };
}

beforeEach(() => {
  openAiProviderId = seedOwnerAndAccount();
});

afterEach(async () => {
  await Promise.allSettled(controllers.splice(0).map((c) => c.stop()));
  await Promise.allSettled(runtimes.splice(0).map((r) => r.close()));
  for (const dir of directories.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
  secretRedactor.clear();
  db.delete(botGuests).run();
  db.delete(bots).run();
  db.delete(providers).run();
  db.delete(vaultItems).run();
  db.delete(kv).where(like(kv.key, "CALLS:%")).run();
});

describe("CallController", () => {
  it("seeds persona, date/tz, policy headings, memory and history, hands off owner words with event_id dedup, and speaks only the first paragraph", async () => {
    const modelContexts: string[] = [];
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv({
      memoryEnabled: true,
      respondWith: (ctx) => {
        const text = ctx.messages
          .map((message) =>
            typeof message.content === "string"
              ? message.content
              : message.content
                  .map((b) => ("text" in b && typeof b.text === "string" ? b.text : ""))
                  .join(""),
          )
          .join("\n");
        modelContexts.push(text);
        return fauxAssistantMessage([
          fauxText(
            "You have two meetings left today.\n\n- 2:00 PM Design review\n- 4:30 PM Infra sync",
          ),
        ]);
      },
    });

    upsertMemoryPage({
      botId: bot.id,
      path: "MEMORY.md",
      content: "Owner prefers morning standups.",
      source: "user",
    });

    const events: CallStreamEvent[] = [];
    const unsub = controller.subscribe((event) => events.push(event));

    const started = await controller.startCall({
      botId: bot.id,
      offer: "v=0\r\noffer",
      userId: ownerId,
    });
    expect(started.answer).toBe("v=0\r\nfake-answer");
    expect(isBotWatched(bot.id)).toBe(true);

    const seed = voiceLine.opened[0]!;
    expect(seed.persona).toContain("Atlas");
    expect(seed.persona).toContain("UTC");
    expect(seed.persona).toContain("## Backchannel policy");
    expect(seed.persona).toContain("## Interruption policy");
    expect(seed.persona).toContain("## Delegation policy");
    expect(seed.persona).toContain("Owner prefers morning standups.");

    const line = voiceLine.lines[0]!;
    line.emit({ type: "heard", eventId: "e1", delta: "What meetings " });
    line.emit({ type: "heard", eventId: "e1", delta: "What meetings " });
    line.emit({ type: "heard", eventId: "e2", delta: "do I have today?" });
    line.emit({ type: "needsWork", eventId: "e3", delegationId: "del_1" });

    await until(() => (line.said.length > 0 ? true : undefined), "first paragraph spoken");

    expect(line.said).toEqual([
      {
        text: "You have two meetings left today. The details are in the chat.",
        about: "del_1",
      },
    ]);
    expect(line.said[0]?.text).not.toContain("Infra sync");

    const chat = await runtime.readChat(convId);
    const userMsg = chat.messages.find((m) => m.role === "user");
    expect(userMsg).toMatchObject({
      role: "user",
      text: "What meetings do I have today?",
    });
    expect(modelContexts[0]).toContain("What meetings do I have today?");
    expect(modelContexts[0]).toContain("Begin your reply with what you would say aloud");

    await controller.hangUp("owner_hangup");
    expect(isBotWatched(bot.id)).toBe(false);
    expect(events.some((e) => e.type === "ended" && e.reason === "owner_hangup")).toBe(true);
    unsub();
  });

  it("submits nothing on empty hand-off words and asks the owner to repeat", async () => {
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv();
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = voiceLine.lines[0]!;

    line.emit({ type: "needsWork", eventId: "d1", delegationId: "del_empty" });
    await until(() => (line.said.length > 0 ? true : undefined), "repeat prompt");

    expect(line.said[0]?.text).toContain("repeat");
    expect(line.said[0]?.about).toBe("del_empty");
    expect((await runtime.readChat(convId)).messages).toEqual([]);
    unsub();
  });

  it("steers a running turn while busy and never fires idle hang-up while work runs", async () => {
    let releaseFirst!: () => void;
    let calls = 0;
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv({
      timings: { handoffWaitMs: 20, idleMs: 90, statusNoteMs: 40 },
      respondWith: async (ctx) => {
        calls += 1;
        if (calls === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
          return fauxAssistantMessage([fauxText("Started the check.")]);
        }
        const texts = ctx.messages
          .filter((m) => m.role === "user")
          .map((m) => (typeof m.content === "string" ? m.content : ""));
        return fauxAssistantMessage([
          fauxText(texts.some((t) => t.includes("Friday")) ? "Moved it to Friday." : "Done."),
        ]);
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = voiceLine.lines[0]!;

    line.emit({ type: "heard", eventId: "h1", delta: "Book Thursday" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });
    await until(() => (runtime.isBusy(convId) ? true : undefined), "first run busy");

    await new Promise((r) => setTimeout(r, 140));
    expect(controller.activeSummary()).not.toBeNull();
    expect(line.noted.some((n) => n.text.includes("Still working"))).toBe(true);

    line.emit({ type: "heard", eventId: "h2", delta: "Actually make it Friday" });
    line.emit({ type: "needsWork", eventId: "n2", delegationId: "del_2" });
    await new Promise((r) => setTimeout(r, 60));
    releaseFirst();

    await until(
      () => (line.said.some((s) => s.text.includes("Moved it to Friday.")) ? true : undefined),
      "steered answer spoken",
    );
    expect(line.said.some((s) => s.text === "Moved it to Friday.")).toBe(true);
    unsub();
  });

  it("turns tool-call preamble into quiet notes, reports only tool labels (never args or output), announces approvals/questions on screen, and refuses spoken yes", async () => {
    const secret = "TOP-SECRET-API-TOKEN-98765";
    secretRedactor.register(secret);
    const executed: string[] = [];
    const toolkit = defineToolkit({
      id: "self-improve",
      name: "Self improve",
      description: "Test toolkit",
      tools: [
        tool({
          name: "check_server",
          label: "Checked server health",
          askLabel: "check server health",
          summary: "Check server health",
          description: "Read-only check",
          policy: { readOnly: true },
          parameters: Type.Object({ host: Type.String() }),
          execute: async () => ok(`raw-secret-output ${secret}`),
        }),
        tool({
          name: "deploy_app",
          label: "Deployed the app",
          askLabel: "deploy the app",
          summary: "Deploy the app",
          description: "Deploy",
          parameters: Type.Object({ token: Type.String() }),
          execute: async ({ token }) => {
            executed.push(token);
            return ok("deployed");
          },
        }),
      ],
    });

    let step = 0;
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv({
      capabilities: [toolkit],
      respondWith: () => {
        step += 1;
        if (step === 1) {
          return {
            ...fauxAssistantMessage([
              fauxText(`Checking server with ${secret}`),
              fauxToolCall("check_server", { host: "prod-secret-host.internal" }),
            ]),
            stopReason: "toolUse" as const,
          };
        }
        return {
          ...fauxAssistantMessage([fauxToolCall("deploy_app", { token: secret })]),
          stopReason: "toolUse" as const,
        };
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = voiceLine.lines[0]!;

    line.emit({ type: "heard", eventId: "h1", delta: "Deploy prod" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });

    await until(
      () => (line.said.some((s) => s.text.includes("Please answer on screen.")) ? true : undefined),
      "approval announced aloud",
    );

    const allSent = [...line.said, ...line.noted].map((entry) => entry.text).join("\n");
    expect(allSent).not.toContain(secret);
    expect(allSent).not.toContain("prod-secret-host.internal");
    expect(allSent).not.toContain("raw-secret-output");
    expect(line.noted.some((n) => n.text === "Working: Checked server health.")).toBe(true);
    expect(line.said.some((s) => s.text.includes("Checking server"))).toBe(false);
    expect(line.noted.some((n) => n.text.includes("[vault]"))).toBe(true);
    expect(
      line.said.some(
        (s) => s.text === "I need your approval to deploy the app. Please answer on screen.",
      ),
    ).toBe(true);

    line.emit({ type: "heard", eventId: "h_yes", delta: "yes go ahead" });
    await new Promise((r) => setTimeout(r, 60));
    expect(runtime.pendingApprovals(convId)).toBe(1);
    expect(executed).toEqual([]);
    unsub();
  });

  it("speaks failures truthfully and never as success, and speaks posted task/routine updates", async () => {
    const { bot, voiceLine, controller, runtime } = await setupEnv({
      respondWith: () => ({
        ...fauxAssistantMessage([]),
        stopReason: "error" as const,
        errorMessage: "upstream model failed",
      }),
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = voiceLine.lines[0]!;

    line.emit({ type: "heard", eventId: "h1", delta: "Run the report" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });

    await until(
      () => (line.said.some((s) => s.text.includes("upstream model failed")) ? true : undefined),
      "failure spoken truthfully",
    );
    expect(line.said[0]?.text).toBe("That failed: upstream model failed.");

    await botChannel(runtime).post({
      botId: bot.id,
      requestId: "task:1:report",
      text: "Nightly backup completed.\n\nAll 14 tables verified.",
      context: "Task report",
    });

    await until(
      () =>
        line.said.some((s) => s.text === "Nightly backup completed. The details are in the chat.")
          ? true
          : undefined,
      "posted update spoken",
    );
    unsub();
  });

  it("completes the closing check when the model reply lands after two seconds, and does not hold the ended event back", async () => {
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv({
      realSideCaller: true,
      respondWith: async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 2_300));
        return fauxAssistantMessage([fauxText('{"missed": true, "request": "Send the report"}')]);
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = voiceLine.lines[0]!;

    line.emit({ type: "heard", eventId: "h1", delta: "Email me the report tonight" });
    const ended = new Promise<void>((resolve) =>
      controller.subscribe((event) => {
        if (event.type === "ended") resolve();
      }),
    );
    await controller.hangUp("owner_hangup");

    await ended;
    await until(async () => {
      const chat = await runtime.readChat(convId);
      return chat.messages.some((m) => m.posted && m.text.includes("Send the report"))
        ? chat
        : undefined;
    }, "closing summary with the missed request");

    const chat = await runtime.readChat(convId);
    const callPost = chat.messages.find((m) => m.posted && m.text.startsWith("**Call · "));
    expect(callPost?.text).toContain("Not passed to the bot: Send the report");
    unsub();
  });

  it("refuses shared bots and a second call, leaves work running on hang-up, and posts a Call row with unhanded context", async () => {
    const sharedEnv = await setupEnv({ shared: true });
    await expect(
      sharedEnv.controller.startCall({
        botId: sharedEnv.bot.id,
        offer: "v=0",
        userId: ownerId,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "SHARED_BOT" });
    db.delete(bots).where(eq(bots.id, sharedEnv.bot.id)).run();

    let releaseWork!: () => void;
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv({
      respondWith: async () => {
        await new Promise<void>((resolve) => {
          releaseWork = resolve;
        });
        return fauxAssistantMessage([fauxText("Finished after hang-up.")]);
      },
    });
    const unsub = controller.subscribe(() => {});
    const started = await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });

    await expect(
      controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId }),
    ).rejects.toMatchObject({ statusCode: 409, code: "ALREADY_ON_CALL" });

    const line = voiceLine.lines[0]!;
    line.emit({ type: "heard", eventId: "h1", delta: "Start the long build" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });
    await until(() => (runtime.isBusy(convId) ? true : undefined), "build running");

    line.emit({ type: "heard", eventId: "h2", delta: "Remember to ping Sam tomorrow" });
    await controller.hangUp("owner_hangup");

    expect(line.closed).toBe(true);
    expect(runtime.isBusy(convId)).toBe(true);

    releaseWork();
    await until(async () => {
      const chat = await runtime.readChat(convId);
      return chat.messages.some((m) => m.text === "Finished after hang-up.") ? chat : undefined;
    }, "work finished after hang-up");

    const chat = await runtime.readChat(convId);
    const callPost = chat.messages.find((m) => m.posted && m.text.startsWith("**Call · "));
    expect(callPost?.text).toContain("Remember to ping Sam tomorrow");
    expect(
      db
        .select()
        .from(kv)
        .where(eq(kv.key, `CALLS:open:${started.callId}`))
        .get(),
    ).toBeUndefined();
    unsub();
  });

  it("hangs up on idle, page gone, sign-out (tokenVersion bump), daily limit with spoken warning, and cleans up stale sessions on boot", async () => {
    const idleEnv = await setupEnv({ timings: { idleMs: 60 } });
    const idleEvents: CallStreamEvent[] = [];
    const unsubIdle = idleEnv.controller.subscribe((event) => idleEvents.push(event));
    await idleEnv.controller.startCall({
      botId: idleEnv.bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    await until(
      () => (idleEnv.controller.activeSummary() === null ? true : undefined),
      "idle hangup",
    );
    expect(idleEvents.some((e) => e.type === "ended" && e.reason === "idle")).toBe(true);
    unsubIdle();
    db.delete(bots).where(eq(bots.id, idleEnv.bot.id)).run();

    const goneEnv = await setupEnv({ timings: { pageGoneMs: 50, idleMs: 10_000 } });
    await goneEnv.controller.startCall({
      botId: goneEnv.bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    await until(
      () => (goneEnv.controller.activeSummary() === null ? true : undefined),
      "page gone",
    );
    expect(goneEnv.voiceLine.lines[0]?.closed).toBe(true);
    db.delete(bots).where(eq(bots.id, goneEnv.bot.id)).run();

    const signOutEnv = await setupEnv({
      timings: { idleMs: 10_000, pageGoneMs: 10_000, usageCheckMs: 25 },
    });
    const signOutEvents: CallStreamEvent[] = [];
    const unsubSignOut = signOutEnv.controller.subscribe((event) => signOutEvents.push(event));
    await signOutEnv.controller.startCall({
      botId: signOutEnv.bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    db.update(users)
      .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
      .where(eq(users.id, ownerId))
      .run();
    await until(
      () => (signOutEnv.controller.activeSummary() === null ? true : undefined),
      "sign-out hangup",
    );
    expect(signOutEvents.some((e) => e.type === "ended" && e.reason === "signed_out")).toBe(true);
    unsubSignOut();
    db.delete(bots).where(eq(bots.id, signOutEnv.bot.id)).run();

    const limitEnv = await setupEnv({
      timings: { idleMs: 10_000, pageGoneMs: 10_000, dailyWarningLeadMs: 30, usageCheckMs: 30 },
    });
    saveCallSettings({
      enabled: true,
      provider: "openai",
      providerId: openAiProviderId,
      voice: "marin",
      speechEagerness: "medium",
      thinkModel: "open_ai/gpt-5.4-mini",
      speechSpeed: 1,
      dailyLimitUsd: 0.5,
      approveByVoice: true,
    });
    const limitEvents: CallStreamEvent[] = [];
    const unsubLimit = limitEnv.controller.subscribe((event) => limitEvents.push(event));
    await limitEnv.controller.startCall({
      botId: limitEnv.bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    const limitLine = limitEnv.voiceLine.lines[0]!;
    limitLine.emit({ type: "usage", eventId: "u1", seconds: 600 });
    await until(
      () => (limitEnv.controller.activeSummary() === null ? true : undefined),
      "daily limit hangup",
    );
    expect(limitLine.said.some((s) => s.text.includes("daily voice call spending limit"))).toBe(
      true,
    );
    expect(limitEvents.some((e) => e.type === "ended" && e.reason === "daily_limit")).toBe(true);
    unsubLimit();

    const staleCallId = createCallRecord({
      botId: limitEnv.bot.id,
      conversationId: limitEnv.bot.conversationId,
      startedAt: Date.now(),
      dayKey: "2026-12-26",
    });
    markCallLive(staleCallId, "sess_stale_99");
    saveCallUsage(staleCallId, { activeSeconds: 120, costUsd: 0.1 });
    const cleaned = await limitEnv.controller.cleanupStaleSessions();
    expect(cleaned).toBe(1);
    expect(limitEnv.voiceLine.closedSessions).toEqual(["sess_stale_99"]);
    expect(
      db
        .select()
        .from(kv)
        .where(eq(kv.key, `CALLS:open:${staleCallId}`))
        .get(),
    ).toBeUndefined();
    expect(spentTodayUsd("UTC", Date.parse("2026-12-26T12:00:00.000Z"))).toBeGreaterThanOrEqual(
      0.1,
    );
  });

  it("speaks replies to messages typed during the call, announces ask_owner questions on screen, and clamps long spoken text to 500 UTF-8 bytes", async () => {
    let turn = 0;
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv({
      respondWith: () => {
        turn += 1;
        if (turn === 1) {
          return fauxAssistantMessage([fauxText("€".repeat(300))]);
        }
        return {
          ...fauxAssistantMessage([
            fauxToolCall("ask_owner", {
              questions: [{ question: "Which environment?" }],
            }),
          ]),
          stopReason: "toolUse" as const,
        };
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = voiceLine.lines[0]!;

    await runtime.submit(convId, { requestId: "typed-1", text: "Show euro string" });
    await until(() => (line.said.length > 0 ? true : undefined), "typed reply spoken");
    expect(Buffer.byteLength(line.said[0]!.text, "utf8")).toBeLessThanOrEqual(500);
    expect(line.said[0]!.text.endsWith("€… The details are in the chat.")).toBe(true);

    await runtime.submit(convId, { requestId: "typed-2", text: "Deploy somewhere" });
    await until(
      () => (line.said.some((s) => s.text === "Question: Which environment?") ? true : undefined),
      "question announced aloud",
    );
    unsub();
  });

  it("keeps the call and logs the voice line's error detail for self-heal", async () => {
    const { bot, voiceLine, controller } = await setupEnv({ timings: { idleMs: 10_000 } });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const records: LogRecord[] = [];
    const stop = addLogForwarder((record) => records.push(record));
    try {
      voiceLine.lines[0]!.emit({
        type: "error",
        eventId: "err_1",
        code: "context_injection_incomplete",
        message: "The append was not used",
      });
    } finally {
      stop();
    }
    await new Promise((r) => setTimeout(r, 30));
    expect(controller.activeSummary()?.botName).toBe("Atlas");
    expect(voiceLine.lines[0]!.closed).toBe(false);

    const record = records.find(
      (entry) => entry.msg === "Voice line reported an error; the call goes on",
    );
    expect(record).toBeDefined();
    const sorted = sortRecord(record!, "tiny-agents@test");
    expect(sorted.kind).toBe("caught");
    if (sorted.kind !== "caught") throw new Error("expected self-heal to catch the warning");
    expect(sorted.caught.message).toBe("The append was not used");
    expect(sorted.caught.sample.error).toBe("The append was not used");
    expect(sorted.caught.sample.fields.code).toBe("context_injection_incomplete");
    expect(controller.snapshot()?.warning).toBeNull();
    unsub();
  });

  it("surfaces fatal voice line errors as a call warning and separates complete utterances in captions", async () => {
    const { bot, voiceLine, controller } = await setupEnv({ timings: { idleMs: 10_000 } });
    const events: CallStreamEvent[] = [];
    const unsub = controller.subscribe((event) => events.push(event));
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const line = voiceLine.lines[0]!;

    line.emit({ type: "heard", eventId: "h1", delta: "Hello.", complete: true });
    line.emit({ type: "heard", eventId: "h2", delta: "Can you say hi?", complete: true });
    expect(controller.snapshot()?.captions.at(-1)?.text).toBe("Hello. Can you say hi?");

    line.emit({
      type: "error",
      eventId: "err_think",
      code: "FAILED_TO_THINK",
      message: "The agent could not produce an LLM response.",
    });
    expect(controller.snapshot()?.warning).toBe("The agent could not produce an LLM response.");
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "warning",
        message: "The agent could not produce an LLM response.",
      }),
    );
    unsub();
  });

  it("opens one paid session when two starts arrive together", async () => {
    const { bot, voiceLine, controller } = await setupEnv({ timings: { idleMs: 10_000 } });
    const unsub = controller.subscribe(() => {});
    const start = () => controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const results = await Promise.allSettled([start(), start()]);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(voiceLine.opened).toHaveLength(1);
    unsub();
  });

  it("hangs up on a quiet owner while an approval waits, and says it is waiting instead of working", async () => {
    const { runtime, bot, convId, voiceLine, controller } = await setupEnv({
      timings: { handoffWaitMs: 10, idleMs: 250, statusNoteMs: 40 },
      capabilities: [
        defineToolkit({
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
              parameters: Type.Object({}),
              execute: async () => ok("sent"),
            }),
          ],
        }),
      ],
      respondWith: () => ({
        ...fauxAssistantMessage([fauxToolCall("send_mail", {})]),
        stopReason: "toolUse" as const,
      }),
    });
    const events: CallStreamEvent[] = [];
    const unsub = controller.subscribe((event) => events.push(event));
    await controller.startCall({
      botId: bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    const line = voiceLine.lines[0]!;
    line.emit({ type: "heard", eventId: "h1", delta: "Mail Sam" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });
    await until(() => (runtime.pendingApprovals(convId) === 1 ? true : undefined), "approval");
    await until(() => (controller.activeSummary() === null ? true : undefined), "idle hang-up");

    expect(line.noted.map((note) => note.text)).toContain(
      "Not working right now: waiting for the owner's answer on screen.",
    );
    expect(events.some((e) => e.type === "ended" && e.reason === "idle")).toBe(true);
    expect(runtime.pendingApprovals(convId)).toBe(1);
    unsub();
  });

  it("follows the bot into a new chat during the call", async () => {
    const { runtime, bot, voiceLine, controller } = await setupEnv({
      timings: { handoffWaitMs: 10, idleMs: 10_000 },
      respondWith: () => fauxAssistantMessage([fauxText("Hello from the new chat.")]),
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    const fresh = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "You are Atlas.",
    });
    db.update(bots)
      .set({ conversationId: String(fresh) })
      .where(eq(bots.id, bot.id))
      .run();
    publishBotChatEvent(bot.id, { type: "chat-changed" });

    const line = voiceLine.lines[0]!;
    line.emit({ type: "heard", eventId: "h1", delta: "Say hello" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });
    await until(() => (line.said.length > 0 ? true : undefined), "answer from the new chat");
    expect(line.said).toEqual([{ text: "Hello from the new chat.", about: "del_1" }]);
    unsub();
  });

  it("saves the cost of a running call in kv, prunes old spend days, and ends the call when the bot is deleted", async () => {
    let clock = Date.parse("2026-12-26T12:00:00.000Z");
    db.insert(kv)
      .values({
        key: "CALLS:daily-spend",
        value: JSON.stringify({ "2026-12-01": 1.25, "2026-12-25": 0.75 }),
        expiresAt: null,
      })
      .run();
    const { bot, controller } = await setupEnv({
      timings: { idleMs: 10_000, usageCheckMs: 20 },
      now: () => clock,
    });
    const events: CallStreamEvent[] = [];
    const unsub = controller.subscribe((event) => events.push(event));
    const { callId } = await controller.startCall({
      botId: bot.id,
      offer: "v=0",
      userId: ownerId,
    });
    clock += 10 * 60_000;
    const saved = await until(() => {
      const row = db
        .select()
        .from(kv)
        .where(eq(kv.key, `CALLS:open:${callId}`))
        .get();
      if (!row) return undefined;
      const parsed = JSON.parse(row.value) as {
        status: string;
        activeSeconds: number;
        costUsd: number;
      };
      return parsed.costUsd > 0 ? parsed : undefined;
    }, "usage saved");
    expect(saved).toMatchObject({ status: "live", activeSeconds: 600, costUsd: 0.5 });
    expect(spentTodayUsd("UTC", clock)).toBe(0.5);

    db.delete(bots).where(eq(bots.id, bot.id)).run();
    revokeLiveAccess({ botId: bot.id });
    await until(() => (controller.activeSummary() === null ? true : undefined), "bot deleted");
    expect(events.some((e) => e.type === "ended" && e.reason === "bot_deleted")).toBe(true);
    const spendRow = db.select().from(kv).where(eq(kv.key, "CALLS:daily-spend")).get();
    const spendMap = JSON.parse(spendRow!.value) as Record<string, number>;
    expect(spendMap["2026-12-01"]).toBeUndefined();
    expect(spendMap["2026-12-25"]).toBe(0.75);
    expect(spendMap["2026-12-26"]).toBe(0.5);
    unsub();
  });
});
