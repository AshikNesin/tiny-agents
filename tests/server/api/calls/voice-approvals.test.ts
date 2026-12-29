import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { users } from "@groot/core/database/schema";
import { until } from "../../fixtures/until";
import { db, bots, kv, providers, vaultItems } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { openBotChat } from "../../../../apps/web/src/server/api/bots/bots.chat";
import {
  checkVoiceApprovalEligibility,
  parseApprovalUtterance,
  verifyOwnerTiming,
  type ApprovalUtteranceKind,
} from "../../../../apps/web/src/core-plugins/calls/server/calls.approvals";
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
import { defineToolkit, tool } from "../../../../packages/agent/src/toolkit";
import { ok } from "../../../../packages/agent/src/toolkits/result";
import type { ChatToolCall } from "../../../../packages/agent/src/types";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../../packages/agent/src/testing";

class FakeLine implements OpenLine {
  readonly sessionId = "sess_app_1";
  readonly answer = "v=0\r\nfake";
  readonly transport = "webrtc" as const;
  readonly said: { text: string; about?: string }[] = [];
  readonly noted: { text: string; about?: string }[] = [];
  closed = false;
  readonly #listeners = new Set<(event: LineEvent) => void>();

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
let providerId = "";

beforeEach(() => {
  const existing = db.select().from(users).all();
  ownerId =
    existing[0]?.id ??
    db
      .insert(users)
      .values({ email: "app-owner@example.com", name: "Owner", password: "!", isAdmin: true })
      .returning({ id: users.id })
      .get().id;
  const item = db
    .insert(vaultItems)
    .values({
      handle: `openai-app-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      kind: "api_key",
      backend: "local",
      externalId: "ext-app",
      label: "OpenAI",
    })
    .returning({ id: vaultItems.id })
    .get();
  const provider = db
    .insert(providers)
    .values({
      name: "OpenAI Approvals",
      kind: "openai",
      baseUrl: "https://api.openai.com/v1",
      credentialItemId: item.id,
      enabled: true,
      status: "ok",
    })
    .returning({ id: providers.id })
    .get();
  providerId = provider.id;
  saveCallSettings({
    enabled: true,
    provider: "openai",
    providerId,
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

async function setup(options: {
  capabilities?: Parameters<typeof openTestRuntime>[0]["capabilities"];
  respondWith: Parameters<typeof openTestRuntime>[0]["respondWith"];
  approvalQuietMs?: number;
  autonomy?: "ask" | "prepare" | "act";
}) {
  const dir = await mkdtemp(join(tmpdir(), "tiny-agents-voice-approvals-"));
  directories.push(dir);
  const runtime = await openTestRuntime({
    storePath: join(dir, "agent.db"),
    capabilities: options.capabilities,
    respondWith: options.respondWith,
  });
  runtimes.push(runtime);
  const convId = await runtime.createConversation({
    modelId: TEST_MODEL,
    systemPrompt: "You are Atlas.",
    capabilities: {
      enabled: ["questions", ...(options.capabilities ?? []).map((cap) => cap.id)],
      permissions: {},
    },
  });
  const bot = db
    .insert(bots)
    .values({
      name: "Atlas",
      description: "Helper",
      systemPrompt: "You are Atlas.",
      modelId: null,
      conversationId: String(convId),
      autonomy: options.autonomy ?? "ask",
    })
    .returning()
    .get();
  const line = new FakeLine();
  const voiceLine: VoiceLine = { open: async () => line };
  const controller = new CallController({
    providers: [withLine(openai({ resolveKey: async () => "sk-fake" }), voiceLine)],
    runtime,
    channel: botChannel(runtime),
    sideCaller: { complete: async () => undefined },
    timeZone: () => "UTC",
    timings: {
      handoffWaitMs: 20,
      approvalQuietMs: options.approvalQuietMs ?? 50,
      idleMs: 30_000,
      pageGoneMs: 30_000,
    },
  });
  controllers.push(controller);
  return { runtime, bot, convId, line, controller };
}

describe("voice approval utterance parser", () => {
  const cases: ReadonlyArray<readonly [string, ApprovalUtteranceKind]> = [
    ["yes", "yes"],
    ["Yes!", "yes"],
    ["yeah", "yes"],
    ["yep", "yes"],
    ["go ahead", "yes"],
    ["do it", "yes"],
    ["approve", "yes"],
    ["approved", "yes"],
    ["allow it", "yes"],
    ["yes please", "yes"],
    ["please go ahead", "yes"],
    ["yes, yes", "yes"],
    ["yeah, do it please", "yes"],
    ["no", "no"],
    ["nope", "no"],
    ["don't", "no"],
    ["do not", "no"],
    ["stop", "no"],
    ["cancel", "no"],
    ["deny", "no"],
    ["no, stop", "no"],
    ["please cancel", "no"],
    ["ok", "unclear"],
    ["okay", "unclear"],
    ["sure", "unclear"],
    ["fine", "unclear"],
    ["mm-hm", "unclear"],
    ["uh-huh", "unclear"],
    ["please", "unclear"],
    ["yes?", "unclear"],
    ["no?", "unclear"],
    ["always allow", "unclear"],
    ["yes always allow", "unclear"],
    ["yes, but make it Friday", "message"],
    ["yes, and also copy Sam", "message"],
    ["I said yes to the calendar invite", "message"],
    ["actually change the recipient to Bob", "message"],
  ];

  it.each(cases)("parses %j as %s", (utterance, expected) => {
    expect(parseApprovalUtterance(utterance)).toBe(expected);
  });

  it("enforces echo overlap, prompt-spoken, and missing-timing rules", () => {
    expect(
      verifyOwnerTiming({
        promptSpoken: false,
        promptSpeechEndMs: null,
        assistantRanges: [],
        ownerChunks: [{ text: "yes", startMs: 1_000, endMs: 1_200 }],
      }),
    ).toEqual({ ok: false, reason: "not_spoken" });

    expect(
      verifyOwnerTiming({
        promptSpoken: true,
        promptSpeechEndMs: 1_000,
        assistantRanges: [{ startMs: 200, endMs: 1_000 }],
        ownerChunks: [{ text: "yes", startMs: undefined, endMs: undefined }],
      }),
    ).toEqual({ ok: false, reason: "missing_timing" });

    expect(
      verifyOwnerTiming({
        promptSpoken: true,
        promptSpeechEndMs: 1_000,
        assistantRanges: [{ startMs: 200, endMs: 1_000 }],
        ownerChunks: [{ text: "yes", startMs: 900, endMs: 1_100 }],
      }),
    ).toEqual({ ok: false, reason: "before_prompt_end" });

    expect(
      verifyOwnerTiming({
        promptSpoken: true,
        promptSpeechEndMs: 1_000,
        assistantRanges: [
          { startMs: 200, endMs: 1_000 },
          { startMs: 1_400, endMs: 1_900 },
        ],
        ownerChunks: [{ text: "yes", startMs: 1_300, endMs: 1_500 }],
      }),
    ).toEqual({ ok: false, reason: "echo_overlap" });

    expect(
      verifyOwnerTiming({
        promptSpoken: true,
        promptSpeechEndMs: 1_000,
        assistantRanges: [{ startMs: 200, endMs: 1_000 }],
        ownerChunks: [{ text: "yes", startMs: 1_150, endMs: 1_400 }],
      }),
    ).toEqual({ ok: true });
  });

  it("refuses every forbidden class and shape in eligibility check", () => {
    const baseCall: ChatToolCall = {
      id: "tc1",
      name: "send_mail",
      args: { intent: "Send the invoice to Sam" },
      status: "awaiting_approval",
      taskId: 1,
    };
    const commitTool = {
      name: "send_mail",
      label: "Sent mail",
      askLabel: "send mail",
      description: "",
    };

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: false,
        call: baseCall,
        toolInfo: commitTool,
      }),
    ).toMatchObject({ eligible: false, reason: "setting_off" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: baseCall,
        toolInfo: { ...commitTool, askOnly: true },
      }),
    ).toMatchObject({ eligible: false, reason: "forbidden_class" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: {
          ...baseCall,
          vault: {
            handle: "h",
            label: "Bank",
            kind: "login",
            tool: "t",
            target: "x",
            grantable: false,
          },
        },
        toolInfo: commitTool,
      }),
    ).toMatchObject({ eligible: false, reason: "vault" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: {
          ...baseCall,
          credentials: {
            status: "pending",
            origin: "https://x.com",
            title: "Sign in",
            purpose: "Sign in",
            fields: [],
          },
        },
        toolInfo: commitTool,
      }),
    ).toMatchObject({ eligible: false, reason: "credentials" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: { ...baseCall, takeover: { status: "pending", reason: "2FA" } },
        toolInfo: commitTool,
      }),
    ).toMatchObject({ eligible: false, reason: "takeover" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: { ...baseCall, name: "save_skill" },
        toolInfo: { name: "save_skill", label: "Saved skill", description: "", prepare: true },
      }),
    ).toMatchObject({ eligible: false, reason: "forbidden_tool" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: { ...baseCall, asking: "Always allow send_mail?" },
        toolInfo: commitTool,
      }),
    ).toMatchObject({ eligible: false, reason: "forbidden_prompt" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: { ...baseCall, args: {} },
        toolInfo: commitTool,
      }),
    ).toMatchObject({ eligible: false, reason: "missing_intent" });

    expect(
      checkVoiceApprovalEligibility({
        approveByVoice: true,
        call: baseCall,
        toolInfo: commitTool,
      }),
    ).toMatchObject({
      eligible: true,
      actionClass: "commit",
      intent: "Send the invoice to Sam",
    });
  });
});

describe("voice approvals and questions in CallController", () => {
  it("approves commit call with intent by voice, suppresses delegation for yes, and blocks echo/missing-timing/pre-speech", async () => {
    const executed: string[] = [];
    const toolkit = defineToolkit({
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
            executed.push(to);
            return ok("sent");
          },
        }),
      ],
    });
    let calls = 0;
    const { runtime, bot, convId, line, controller } = await setup({
      capabilities: [toolkit],
      respondWith: () => {
        calls += 1;
        if (calls === 1) {
          return {
            ...fauxAssistantMessage([
              fauxToolCall("send_mail", {
                to: "secret-recipient@private.test",
                intent: "Send the invoice to Sam",
              }),
            ]),
            stopReason: "toolUse" as const,
          };
        }
        return fauxAssistantMessage([fauxText("Email sent to Sam.")]);
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });

    line.emit({ type: "heard", eventId: "h0", delta: "Send the invoice" });
    line.emit({ type: "needsWork", eventId: "n0", delegationId: "del_1" });

    await until(
      () =>
        line.said.some(
          (s) =>
            s.text ===
            "I need your approval to send mail: Send the invoice to Sam. Should I go ahead?",
        )
          ? true
          : undefined,
      "approval prompt sent",
    );
    expect(line.said[0]?.text).not.toContain("secret-recipient@private.test");

    line.emit({
      type: "said",
      eventId: "s_other",
      delta: "One moment.",
      line: "One moment.",
      startMs: 100,
      endMs: 400,
    });
    line.emit({ type: "heard", eventId: "h_early", delta: "yes", startMs: 500, endMs: 700 });
    await new Promise((r) => setTimeout(r, 90));
    expect(runtime.pendingApprovals(convId)).toBe(1);

    line.emit({
      type: "said",
      eventId: "s_prompt",
      delta: "I need your approval to send mail: Send the invoice to Sam. Should I go ahead?",
      startMs: 1_000,
      endMs: 2_500,
    });

    line.emit({ type: "heard", eventId: "h_echo", delta: "yes", startMs: 2_200, endMs: 2_600 });
    await new Promise((r) => setTimeout(r, 90));
    expect(runtime.pendingApprovals(convId)).toBe(1);

    line.emit({ type: "heard", eventId: "h_notime", delta: "yes" });
    await new Promise((r) => setTimeout(r, 90));
    expect(runtime.pendingApprovals(convId)).toBe(1);

    line.emit({
      type: "heard",
      eventId: "h_yes",
      delta: "yes please",
      startMs: 2_700,
      endMs: 3_100,
    });
    line.emit({ type: "needsWork", eventId: "n_yes", delegationId: "del_yes" });

    await until(() => (executed.length === 1 ? true : undefined), "tool executed after voice yes");
    expect(executed).toEqual(["secret-recipient@private.test"]);
    expect(line.said.some((s) => s.text === "Approved.")).toBe(true);

    const chat = await runtime.readChat(convId);
    const userTexts = chat.messages.filter((m) => m.role === "user").map((m) => m.text);
    expect(userTexts).toEqual(["Send the invoice"]);
    unsub();
  });

  it("handles two pending approvals one at a time, unclear retries to screen fallback, corrections, screen-first settle, setting off, and hang-up race", async () => {
    const executed: string[] = [];
    const toolkit = defineToolkit({
      id: "self-improve",
      name: "Work",
      description: "Work",
      tools: [
        tool({
          name: "draft_note",
          label: "Drafted note",
          askLabel: "draft a note",
          summary: "Draft note",
          description: "Prepare class tool",
          policy: { prepare: true },
          parameters: Type.Object({ name: Type.String(), intent: Type.Optional(Type.String()) }),
          execute: async ({ name }) => {
            executed.push(name);
            return ok(`drafted ${name}`);
          },
        }),
      ],
    });

    let step = 0;
    const { runtime, bot, convId, line, controller } = await setup({
      capabilities: [toolkit],
      respondWith: () => {
        step += 1;
        if (step === 1) {
          return {
            ...fauxAssistantMessage([
              fauxToolCall("draft_note", { name: "first", intent: "Draft alpha" }),
              fauxToolCall("draft_note", { name: "second", intent: "Draft beta" }),
            ]),
            stopReason: "toolUse" as const,
          };
        }
        return fauxAssistantMessage([fauxText("All done.")]);
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });

    line.emit({ type: "heard", eventId: "h1", delta: "Draft two notes" });
    line.emit({ type: "needsWork", eventId: "n1", delegationId: "del_1" });

    await until(() => (runtime.pendingApprovals(convId) === 2 ? true : undefined), "two pending");
    await until(() => (line.said.length === 1 ? true : undefined), "only first asked");
    expect(line.said[0]?.text).toContain("Draft alpha");

    line.emit({
      type: "said",
      eventId: "s1",
      delta: "Should I go ahead?",
      startMs: 100,
      endMs: 500,
    });
    line.emit({ type: "heard", eventId: "h_ok", delta: "okay", startMs: 700, endMs: 900 });
    await until(
      () => (line.said.some((s) => s.text.includes("clear yes or no")) ? true : undefined),
      "re-asked once",
    );
    expect(runtime.pendingApprovals(convId)).toBe(2);

    line.emit({
      type: "said",
      eventId: "s2",
      delta: "Say yes or no.",
      startMs: 1_000,
      endMs: 1_500,
    });
    line.emit({
      type: "heard",
      eventId: "h_corr",
      delta: "yes, but make it Friday",
      startMs: 1_600,
      endMs: 2_200,
    });
    await until(async () => {
      const state = await runtime.readChat(convId);
      return state.queued.some((q) => q.text === "yes, but make it Friday") ? true : undefined;
    }, "correction submitted while approval stays open");
    expect(runtime.pendingApprovals(convId)).toBe(2);

    line.emit({ type: "heard", eventId: "h_sure", delta: "sure", startMs: 2_300, endMs: 2_500 });
    await until(
      () =>
        line.said.some((s) => s.text === "Please answer that one on screen.") ? true : undefined,
      "second unclear falls back to screen",
    );
    expect(runtime.pendingApprovals(convId)).toBe(2);

    const chat = await openBotChat(bot.id, runtime);
    const state = await chat.read();
    const pendingTasks = state.messages
      .flatMap((m) => m.toolCalls ?? [])
      .filter((tc) => tc.status === "awaiting_approval" && tc.taskId !== undefined)
      .map((tc) => tc.taskId!);
    await chat.decide(
      pendingTasks[0]!,
      { decision: "approved" },
      { kind: "owner", userId: ownerId },
    );

    await until(
      () => (line.said.some((s) => s.text.includes("Draft beta")) ? true : undefined),
      "second approval asked after first settled on screen",
    );
    expect(line.said.some((s) => s.text === "Approved.")).toBe(false);

    line.emit({ type: "said", eventId: "s3", delta: "Draft beta?", startMs: 3_000, endMs: 3_500 });
    line.emit({ type: "heard", eventId: "h_no", delta: "cancel", startMs: 3_600, endMs: 3_900 });
    await until(
      () => (line.said.some((s) => s.text === "Okay, I cancelled that.") ? true : undefined),
      "second denied by voice",
    );
    expect(executed).toEqual(["first"]);
    unsub();
  });

  it("refuses voice approval when setting is off and cancels pending decision on hang-up", async () => {
    const executed: string[] = [];
    const toolkit = defineToolkit({
      id: "self-improve",
      name: "Work",
      description: "Work",
      tools: [
        tool({
          name: "draft_note",
          label: "Drafted note",
          askLabel: "draft a note",
          summary: "Draft note",
          description: "Prepare class tool",
          policy: { prepare: true },
          parameters: Type.Object({ intent: Type.Optional(Type.String()) }),
          execute: async () => {
            executed.push("ran");
            return ok("ok");
          },
        }),
      ],
    });

    saveCallSettings({
      enabled: true,
      provider: "openai",
      providerId,
      voice: "marin",
      speechEagerness: "medium",
      thinkModel: "open_ai/gpt-5.4-mini",
      speechSpeed: 1,
      dailyLimitUsd: 5,
      approveByVoice: false,
    });
    const envOff = await setup({
      capabilities: [toolkit],
      respondWith: () => ({
        ...fauxAssistantMessage([fauxToolCall("draft_note", { intent: "Draft summary" })]),
        stopReason: "toolUse" as const,
      }),
    });
    const unsubOff = envOff.controller.subscribe(() => {});
    await envOff.controller.startCall({ botId: envOff.bot.id, offer: "v=0", userId: ownerId });
    await envOff.runtime.submit(envOff.convId, { requestId: "r-off", text: "Draft it" });
    await until(
      () =>
        envOff.line.said.some(
          (s) => s.text === "I need your approval to draft a note. Please answer on screen.",
        )
          ? true
          : undefined,
      "screen only when setting off",
    );
    envOff.line.emit({
      type: "said",
      eventId: "so1",
      delta: "answer on screen",
      startMs: 100,
      endMs: 400,
    });
    envOff.line.emit({ type: "heard", eventId: "ho1", delta: "yes", startMs: 600, endMs: 900 });
    await new Promise((r) => setTimeout(r, 90));
    expect(envOff.runtime.pendingApprovals(envOff.convId)).toBe(1);
    expect(executed).toEqual([]);
    await envOff.controller.hangUp("owner_hangup");
    unsubOff();
    db.delete(bots).run();

    saveCallSettings({
      enabled: true,
      provider: "openai",
      providerId,
      voice: "marin",
      speechEagerness: "medium",
      thinkModel: "open_ai/gpt-5.4-mini",
      speechSpeed: 1,
      dailyLimitUsd: 5,
      approveByVoice: true,
    });
    const envRace = await setup({
      capabilities: [toolkit],
      approvalQuietMs: 150,
      respondWith: () => ({
        ...fauxAssistantMessage([fauxToolCall("draft_note", { intent: "Draft plan" })]),
        stopReason: "toolUse" as const,
      }),
    });
    const unsubRace = envRace.controller.subscribe(() => {});
    await envRace.controller.startCall({ botId: envRace.bot.id, offer: "v=0", userId: ownerId });
    await envRace.runtime.submit(envRace.convId, { requestId: "r-race", text: "Draft it" });
    await until(() => (envRace.line.said.length > 0 ? true : undefined), "prompt sent");
    envRace.line.emit({
      type: "said",
      eventId: "sr1",
      delta: "go ahead?",
      startMs: 100,
      endMs: 400,
    });
    envRace.line.emit({ type: "heard", eventId: "hr1", delta: "yes", startMs: 500, endMs: 700 });
    await envRace.controller.hangUp("owner_hangup");
    await new Promise((r) => setTimeout(r, 200));
    expect(envRace.runtime.pendingApprovals(envRace.convId)).toBe(1);
    expect(executed).toEqual([]);
    unsubRace();
  });

  it("answers single ask_owner questions by voice and falls back to screen for multi-question cards", async () => {
    let step = 0;
    const { runtime, bot, convId, line, controller } = await setup({
      respondWith: () => {
        step += 1;
        if (step === 1) {
          return {
            ...fauxAssistantMessage([
              fauxToolCall("ask_owner", {
                questions: [
                  {
                    question: "Which environment?",
                    options: [{ label: "Staging" }, { label: "Production" }],
                  },
                ],
              }),
            ]),
            stopReason: "toolUse" as const,
          };
        }
        if (step === 2) {
          return fauxAssistantMessage([fauxText("Deploying to staging.")]);
        }
        return {
          ...fauxAssistantMessage([
            fauxToolCall("ask_owner", {
              questions: [{ question: "First question?" }, { question: "Second question?" }],
            }),
          ]),
          stopReason: "toolUse" as const,
        };
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });

    await runtime.submit(convId, { requestId: "q1", text: "Deploy now" });
    await until(
      () =>
        line.said.some(
          (s) => s.text === "Question: Which environment? Options: Staging, Production.",
        )
          ? true
          : undefined,
      "single question read aloud",
    );

    line.emit({
      type: "said",
      eventId: "sq1",
      delta: "Question: Which environment?",
      startMs: 100,
      endMs: 500,
    });
    line.emit({ type: "heard", eventId: "hq1", delta: "Staging", startMs: 650, endMs: 900 });

    await until(
      () => (line.said.some((s) => s.text === "Deploying to staging.") ? true : undefined),
      "answered by voice and bot continued",
    );
    const chatAfterSingle = await runtime.readChat(convId);
    const askCall = chatAfterSingle.messages
      .flatMap((m) => m.toolCalls ?? [])
      .find((tc) => tc.name === "ask_owner");
    expect(askCall?.answers).toEqual([{ selected: ["Staging"] }]);

    await runtime.submit(convId, { requestId: "q2", text: "Ask two things" });
    await until(
      () =>
        line.said.some(
          (s) => s.text === "I have 2 questions for you. Please answer them on screen.",
        )
          ? true
          : undefined,
      "multi-question fell back to screen",
    );
    unsub();
  });

  it("keeps always-class and save_skill approvals screen-only end to end", async () => {
    const executed: string[] = [];
    const toolkit = defineToolkit({
      id: "self-improve",
      name: "Dangerous",
      description: "Dangerous tools",
      tools: [
        tool({
          name: "delete_database",
          label: "Deleted database",
          askLabel: "delete the database",
          summary: "Delete database",
          description: "Always-class destructive tool",
          policy: { askOnly: true },
          parameters: Type.Object({ intent: Type.Optional(Type.String()) }),
          execute: async () => {
            executed.push("delete_database");
            return ok("deleted");
          },
        }),
        tool({
          name: "save_skill",
          label: "Saved skill",
          askLabel: "save a skill",
          summary: "Save skill",
          description: "Forbidden by voice",
          policy: { prepare: true },
          parameters: Type.Object({ intent: Type.Optional(Type.String()) }),
          execute: async () => {
            executed.push("save_skill");
            return ok("saved");
          },
        }),
      ],
    });
    let calls = 0;
    const { runtime, bot, convId, line, controller } = await setup({
      capabilities: [toolkit],
      respondWith: () => {
        calls += 1;
        if (calls === 1) {
          return {
            ...fauxAssistantMessage([
              fauxToolCall("delete_database", { intent: "Drop old records" }),
              fauxToolCall("save_skill", { intent: "Save helper skill" }),
            ]),
            stopReason: "toolUse" as const,
          };
        }
        return fauxAssistantMessage([fauxText("Done.")]);
      },
    });
    const unsub = controller.subscribe(() => {});
    await controller.startCall({ botId: bot.id, offer: "v=0", userId: ownerId });
    await runtime.submit(convId, { requestId: "r-forb", text: "Run dangerous tools" });

    await until(
      () => (runtime.pendingApprovals(convId) === 2 ? true : undefined),
      "two forbidden waits",
    );
    await until(
      () =>
        line.said.some(
          (s) => s.text === "I need your approval to delete the database. Please answer on screen.",
        ) &&
        line.said.some(
          (s) => s.text === "I need your approval to save a skill. Please answer on screen.",
        )
          ? true
          : undefined,
      "both forbidden tools announced screen-only",
    );

    line.emit({
      type: "said",
      eventId: "sf1",
      delta: "answer on screen",
      startMs: 100,
      endMs: 500,
    });
    line.emit({ type: "heard", eventId: "hf1", delta: "yes", startMs: 600, endMs: 900 });
    await new Promise((r) => setTimeout(r, 90));
    expect(runtime.pendingApprovals(convId)).toBe(2);
    expect(executed).toEqual([]);
    unsub();
  });
});
