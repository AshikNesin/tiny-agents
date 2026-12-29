import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { hooksOf } from "../../../../packages/plugin/src/index";
import { users } from "@groot/core/database/schema";
import { until } from "../../fixtures/until";
import { db, bots, kv, providers, vaultItems } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { callsPlugin } from "../../../../apps/web/src/core-plugins/calls/plugin";
import { setCallController } from "../../../../apps/web/src/core-plugins/calls/server/calls.instance";
import { openai } from "../../../../apps/web/src/core-plugins/calls/server/providers/openai";
import { withLine } from "./fake-provider";
import { saveCallSettings } from "../../../../apps/web/src/core-plugins/calls/server/calls.settings";
import { CallController } from "../../../../apps/web/src/core-plugins/calls/server/call-controller";
import type {
  LineEvent,
  OpenLine,
  VoiceLine,
} from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import type { AgentRuntime } from "../../../../packages/agent/src/runtime";
import type { ReviewInput, Reviewer } from "../../../../packages/agent/src/reviewer";
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";
import { ok } from "../../../../packages/agent/src/toolkits/result";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";
import { gateUserMessages } from "../../../../packages/agent/src/transcript";

class FakeLine implements OpenLine {
  readonly sessionId = "sess_ctx_1";
  readonly answer = "v=0\r\nfake";
  readonly transport = "webrtc" as const;
  readonly #listeners = new Set<(event: LineEvent) => void>();

  onEvent(listener: (event: LineEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  emit(event: LineEvent): void {
    for (const listener of [...this.#listeners]) listener(event);
  }

  say(): void {}
  note(): void {}
  direct(): void {}
  undelivered() {
    return [];
  }
  async close(): Promise<void> {}
}

const runtimes: AgentRuntime[] = [];
const controllers: CallController[] = [];
const directories: string[] = [];
let ownerId = 1;

function contextText(context: PiContext): string {
  return context.messages
    .map((message) =>
      typeof message.content === "string"
        ? message.content
        : message.content
            .map((block) => ("text" in block && typeof block.text === "string" ? block.text : ""))
            .join(""),
    )
    .join("\n");
}

function mailToolkit(sent: string[]) {
  return defineToolkit({
    id: "self-improve",
    name: "Mail",
    description: "Send emails",
    tools: [
      tool({
        name: "send_email",
        label: "Send an email",
        askLabel: "send an email",
        summary: "Send an email",
        description: "Send an email",
        parameters: Type.Object({ to: Type.String() }),
        execute: async ({ to }) => {
          sent.push(to);
          return ok(`Sent to ${to}`);
        },
      }),
    ],
  });
}

beforeEach(() => {
  const existing = db.select().from(users).all();
  ownerId =
    existing[0]?.id ??
    db
      .insert(users)
      .values({ email: "ctx-owner@example.com", name: "Owner", password: "!", isAdmin: true })
      .returning({ id: users.id })
      .get().id;
  const item = db
    .insert(vaultItems)
    .values({
      handle: `openai-ctx-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      kind: "api_key",
      backend: "local",
      externalId: "ext-ctx",
      label: "OpenAI",
    })
    .returning({ id: vaultItems.id })
    .get();
  const provider = db
    .insert(providers)
    .values({
      name: "OpenAI Ctx",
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
  setCallController(undefined);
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

describe("voice call model.before context isolation", () => {
  it("appends a trailing app note for the model while keeping gate, auto-review, chat and queue to the owner's words", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tiny-agents-call-ctx-"));
    directories.push(dir);
    const seenContexts: PiContext[] = [];
    const reviewInputs: ReviewInput[] = [];
    const sent: string[] = [];
    let releaseSecond!: () => void;
    let modelCalls = 0;

    const reviewer: Reviewer = async (input) => {
      reviewInputs.push(input);
      return { approve: false, classifier: "test/classifier", requested: 0.1, risk: 0.8 };
    };

    const runtime = await openTestRuntime({
      storePath: join(dir, "agent.db"),
      capabilities: [mailToolkit(sent)],
      reviewer,
      ownerUserId: async () => ownerId,
      hooks: () => hooksOf([callsPlugin]),
      respondWith: async (context) => {
        modelCalls += 1;
        seenContexts.push(context);
        if (modelCalls === 1) {
          return {
            ...fauxAssistantMessage([fauxToolCall("send_email", { to: "sam@example.com" })]),
            stopReason: "toolUse" as const,
          };
        }
        await new Promise<void>((resolve) => {
          releaseSecond = resolve;
        });
        return fauxAssistantMessage([fauxText("Did not send.")]);
      },
    });
    runtimes.push(runtime);

    const convId = await runtime.createConversation({
      modelId: TEST_MODEL,
      systemPrompt: "Be helpful.",
      capabilities: {
        enabled: ["self-improve"],
        permissions: { send_email: "ask" },
        autoReview: true,
      },
    });
    const bot = db
      .insert(bots)
      .values({
        name: "Atlas",
        description: "Helper",
        systemPrompt: "Be helpful.",
        modelId: null,
        conversationId: String(convId),
        autoReview: true,
        autonomy: "ask",
      })
      .returning()
      .get();

    const fakeLine = new FakeLine();
    const voiceLine: VoiceLine = { open: async () => fakeLine };
    const controller = new CallController({
      providers: [withLine(openai({ resolveKey: async () => "sk-fake" }), voiceLine)],
      runtime,
      channel: botChannel(runtime),
      timeZone: () => "UTC",
      timings: { handoffWaitMs: 20, idleMs: 30_000, pageGoneMs: 30_000 },
    });
    controllers.push(controller);
    setCallController(controller);

    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });

    fakeLine.emit({
      type: "said",
      eventId: "s1",
      delta: "Should I send the email to sam@example.com?",
    });
    fakeLine.emit({ type: "heard", eventId: "h1", delta: "Check my draft" });
    fakeLine.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });

    await until(
      () => (runtime.pendingApprovals(convId) > 0 ? true : undefined),
      "approval wait from call hand-off",
    );

    expect(seenContexts).toHaveLength(1);
    const tail = seenContexts[0]!.messages.at(-1);
    expect(tail?.role).toBe("user");
    const modelText = contextText(seenContexts[0]!);
    expect(modelText).toContain("[App note — added by tiny-agents, not the owner's words]");
    expect(modelText).toContain("Check my draft");
    expect(modelText).toContain("Should I send the email to sam@example.com?");
    expect(modelText).toContain("Begin your reply with what you would say aloud");

    fakeLine.emit({ type: "heard", eventId: "h2", delta: "Also check the subject line" });
    fakeLine.emit({ type: "needsWork", eventId: "n2", delegationId: "del_2" });
    await until(async () => {
      const state = await runtime.readChat(convId);
      return state.queued.length > 0 ? state : undefined;
    }, "queued steer");

    const chat = await runtime.readChat(convId);
    const userMessage = chat.messages.find((message) => message.role === "user");
    expect(userMessage?.text).toBe("Check my draft");
    expect(userMessage?.text).not.toContain("App note");
    expect(userMessage?.text).not.toContain("sam@example.com");

    expect(chat.queued.map((item) => item.text)).toEqual(["Also check the subject line"]);
    expect(chat.queued[0]?.text).not.toContain("App note");

    expect(reviewInputs).toHaveLength(1);
    expect(reviewInputs[0]?.ownerMessages).toEqual(["Check my draft"]);
    expect(gateUserMessages(chat.messages)).toEqual([{ text: "Check my draft", peer: false }]);
    expect(sent).toEqual([]);

    unsub();
    releaseSecond?.();
  });
});
