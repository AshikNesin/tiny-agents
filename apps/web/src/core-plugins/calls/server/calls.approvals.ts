import { HttpError } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import {
  actionClassOf,
  ApprovalNotPendingError,
  QuestionNotPendingError,
  type AgentRuntime,
  type ChatToolCall,
  type OwnerAnswer,
  type OwnerQuestion,
  type ToolInfo,
  type WaitEvent,
} from "@tiny-agents/agent";
import { gatedCall, statedIntent } from "@tiny-agents/agent/wire";
import { openBotChat } from "../../../server/api/bots/bots.chat";
import { conversationRef } from "../../../server/api/bots/bots.conversation";
import type { ActiveCallPrompt } from "../contract";
import { readCallSettings } from "./calls.settings";
import { fallbackToolLabel, scrubAndClamp } from "./calls.text";
import { isHushCommand } from "./calls.turns";

export type ApprovalUtteranceKind = "yes" | "no" | "unclear" | "message";

export interface SpeechRange {
  readonly startMs: number;
  readonly endMs: number;
}

export interface TimedChunk {
  readonly text: string;
  readonly startMs: number | undefined;
  readonly endMs: number | undefined;
}

export interface VoiceTimingCheck {
  readonly ok: boolean;
  readonly reason?: "not_spoken" | "missing_timing" | "before_prompt_end" | "echo_overlap";
}

export type ApprovalEligibility =
  | {
      readonly eligible: true;
      readonly actionClass: "prepare" | "commit";
      readonly toolName: string;
      readonly askLabel: string;
      readonly intent: string | null;
    }
  | {
      readonly eligible: false;
      readonly reason: string;
      readonly toolName: string;
      readonly askLabel: string;
    };

const FORBIDDEN_VOICE_TOOLS: ReadonlySet<string> = new Set([
  "save_skill",
  "request_credentials",
  "computer_request_takeover",
  "browser_handoff",
  "browser_save_secret",
  "browser_use_vault",
]);

const FORBIDDEN_PROMPT_PATTERN = /always\s+allow|sign[\s-]?in|password|credential|vault/i;
const YES_CORE_PATTERN = /\b(?:yes|yeah|yep|go ahead|do it|approve|approved|allow it)\b/;
const YES_WHOLE_PATTERN =
  /^(?:(?:please|yes|yeah|yep|go ahead|do it|approve|approved|allow it)(?:\s+|$))+$/;
const NO_CORE_PATTERN = /\b(?:no|nope|don't|do not|stop|cancel|deny)\b/;
const NO_WHOLE_PATTERN = /^(?:(?:please|no|nope|don't|do not|stop|cancel|deny)(?:\s+|$))+$/;
const CORRECTION_WORD_PATTERN =
  /\b(?:but|instead|actually|except|change|make|also|send|use|wait|after|before|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|email|message|file|folder)\b/;
const MAX_ASSISTANT_RANGES = 200;

function normalizeUtterance(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[.,!;:\-—()[\]"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseApprovalUtterance(raw: string): ApprovalUtteranceKind {
  const trimmed = raw.trim();
  if (!trimmed) return "unclear";
  const normalized = normalizeUtterance(trimmed);
  if (!normalized) return "unclear";
  const words = normalized.split(" ").filter(Boolean);
  if (trimmed.includes("?")) {
    return words.length <= 3 ? "unclear" : "message";
  }
  if (/\balways\s+allow\b/.test(normalized)) {
    return "unclear";
  }
  if (YES_WHOLE_PATTERN.test(normalized) && YES_CORE_PATTERN.test(normalized)) {
    return "yes";
  }
  if (NO_WHOLE_PATTERN.test(normalized) && NO_CORE_PATTERN.test(normalized)) {
    return "no";
  }
  if (words.length > 3 || (words.length > 2 && CORRECTION_WORD_PATTERN.test(normalized))) {
    return "message";
  }
  return "unclear";
}

export function verifyOwnerTiming(input: {
  readonly promptSpoken: boolean;
  readonly promptSpeechEndMs: number | null;
  readonly assistantRanges: readonly SpeechRange[];
  readonly ownerChunks: readonly TimedChunk[];
}): VoiceTimingCheck {
  if (!input.promptSpoken) return { ok: false, reason: "not_spoken" };
  if (input.promptSpeechEndMs === null || !Number.isFinite(input.promptSpeechEndMs)) {
    return { ok: false, reason: "missing_timing" };
  }
  if (input.ownerChunks.length === 0) return { ok: false, reason: "missing_timing" };
  let ownerStart = Number.POSITIVE_INFINITY;
  let ownerEnd = Number.NEGATIVE_INFINITY;
  for (const chunk of input.ownerChunks) {
    if (
      typeof chunk.startMs !== "number" ||
      typeof chunk.endMs !== "number" ||
      !Number.isFinite(chunk.startMs) ||
      !Number.isFinite(chunk.endMs) ||
      chunk.endMs < chunk.startMs
    ) {
      return { ok: false, reason: "missing_timing" };
    }
    if (chunk.startMs < ownerStart) ownerStart = chunk.startMs;
    if (chunk.endMs > ownerEnd) ownerEnd = chunk.endMs;
  }
  if (ownerStart < input.promptSpeechEndMs) {
    return { ok: false, reason: "before_prompt_end" };
  }
  for (const range of input.assistantRanges) {
    if (ownerStart < range.endMs && ownerEnd > range.startMs) {
      return { ok: false, reason: "echo_overlap" };
    }
  }
  return { ok: true };
}

export function checkVoiceApprovalEligibility(input: {
  readonly approveByVoice: boolean;
  readonly call: ChatToolCall;
  readonly toolInfo: ToolInfo | undefined;
}): ApprovalEligibility {
  const realName = gatedCall(input.call).name;
  const askLabel =
    input.toolInfo?.askLabel ?? `use ${input.toolInfo?.label ?? fallbackToolLabel(realName)}`;
  const fail = (reason: string): ApprovalEligibility => ({
    eligible: false,
    reason,
    toolName: realName,
    askLabel,
  });

  if (!input.approveByVoice) return fail("setting_off");
  if (input.call.status !== "awaiting_approval") return fail("not_pending");
  if (input.call.vault !== undefined) return fail("vault");
  if (input.call.credentials !== undefined) return fail("credentials");
  if (input.call.takeover !== undefined) return fail("takeover");
  if (FORBIDDEN_VOICE_TOOLS.has(realName)) return fail("forbidden_tool");
  if (input.call.asking && FORBIDDEN_PROMPT_PATTERN.test(input.call.asking)) {
    return fail("forbidden_prompt");
  }
  if (!input.toolInfo) return fail("unknown_tool");
  const actionClass = actionClassOf(input.toolInfo);
  if (actionClass !== "prepare" && actionClass !== "commit") return fail("forbidden_class");
  const rawIntent = statedIntent(input.call);
  const cleanIntent = rawIntent ? scrubAndClamp(rawIntent, 160) : null;
  if (actionClass === "commit" && !cleanIntent) return fail("missing_intent");
  return {
    eligible: true,
    actionClass,
    toolName: realName,
    askLabel,
    intent: cleanIntent,
  };
}

function findToolInfo(runtime: AgentRuntime, toolName: string): ToolInfo | undefined {
  for (const capability of runtime.listCapabilities()) {
    for (const tool of capability.tools) {
      if (tool.name === toolName) return tool;
    }
  }
  return undefined;
}

function buildQuestionPrompt(question: OwnerQuestion): string {
  const base = scrubAndClamp(question.question, 240);
  const options = (question.options ?? [])
    .map((option) => scrubAndClamp(option.label, 60))
    .filter(Boolean);
  if (options.length === 0) return `Question: ${base}`;
  return `Question: ${base} Options: ${options.join(", ")}.`;
}

function buildOwnerAnswer(question: OwnerQuestion, utterance: string): OwnerAnswer {
  const clean = utterance.trim();
  const normalized = normalizeUtterance(clean);
  const match = (question.options ?? []).find(
    (option) => normalizeUtterance(option.label) === normalized,
  );
  if (match) return { selected: [match.label] };
  return { selected: [], text: clean };
}

function isNotPendingError(error: unknown): boolean {
  if (error instanceof ApprovalNotPendingError || error instanceof QuestionNotPendingError) {
    return true;
  }
  return error instanceof HttpError && error.statusCode === 409;
}

interface QueuedWait {
  readonly kind: "approval" | "question";
  readonly taskId: number;
  readonly tool?: string;
}

interface ActiveApprovalPrompt {
  readonly kind: "approval";
  readonly taskId: number;
  readonly toolName: string;
  readonly askLabel: string;
  readonly intent: string | null;
  readonly actionClass: "prepare" | "commit";
  promptText: string;
  promptCutOff: boolean;
  promptSpoken: boolean;
  promptSpeechEndMs: number | null;
  ownerChunks: TimedChunk[];
  ownerLineIds: string[];
  clarifyCount: number;
  suppressedDelegationId: string | undefined;
  deciding: boolean;
}

interface ActiveQuestionPrompt {
  readonly kind: "question";
  readonly taskId: number;
  readonly question: OwnerQuestion;
  promptText: string;
  promptCutOff: boolean;
  promptSpoken: boolean;
  promptSpeechEndMs: number | null;
  ownerChunks: TimedChunk[];
  ownerLineIds: string[];
  suppressedDelegationId: string | undefined;
  deciding: boolean;
}

type ActiveVoicePrompt = ActiveApprovalPrompt | ActiveQuestionPrompt;

export interface VoiceWaitHost {
  readonly callId: string;
  readonly botId: string;
  readonly userId: number;
  readonly runtime: AgentRuntime;
  readonly approvalQuietMs: number;
  conversationId(): string;
  activeDelegationId(): string | undefined;
  isAlive(): boolean;
  say(text: string, about?: string): void;
  setActivity(activity: string | null): void;
  setPrompt(prompt: ActiveCallPrompt | null): void;
  onWaitAdded(): void;
  onWaitCleared(): void;
  markLinesHandled(lineIds: readonly string[]): void;
  recordVoiceDecision(entry: string): void;
  submitOwnerMessage(text: string, delegationId?: string): Promise<void>;
}

export class VoiceWaitManager {
  readonly #host: VoiceWaitHost;
  readonly #queue: QueuedWait[] = [];
  readonly #assistantRanges: SpeechRange[] = [];
  #active: ActiveVoicePrompt | null = null;
  #screenTaskId: number | null = null;
  #opening = false;
  #quietTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(host: VoiceWaitHost) {
    this.#host = host;
  }

  hasOpenPrompt(): boolean {
    return this.#active !== null;
  }

  resetSessionTiming(): void {
    this.#assistantRanges.length = 0;
    this.#clearQuietTimer();
    if (this.#active && !this.#active.deciding) {
      this.#active.promptSpoken = false;
      this.#active.promptSpeechEndMs = null;
      this.#active.ownerChunks = [];
      this.#active.ownerLineIds = [];
    }
  }

  stop(): void {
    this.#clearQuietTimer();
    this.#active = null;
    this.#screenTaskId = null;
    this.#queue.length = 0;
  }

  onWaitEvent(event: WaitEvent): void {
    if (!this.#host.isAlive()) return;
    if (Number(event.conversation) !== Number(this.#host.conversationId())) return;
    if (event.change === "removed") {
      const idx = this.#queue.findIndex((item) => item.taskId === event.task);
      if (idx >= 0) this.#queue.splice(idx, 1);
      if (this.#screenTaskId === event.task) {
        this.#screenTaskId = null;
        if (this.#active === null) this.#host.setPrompt(null);
      }
      if (this.#active?.taskId === event.task) {
        this.#clearQuietTimer();
        this.#active = null;
        this.#host.setPrompt(null);
        void this.#openNext();
      }
      this.#host.onWaitCleared();
      return;
    }

    this.#host.onWaitAdded();
    if (
      this.#active?.taskId === event.task ||
      this.#queue.some((item) => item.taskId === event.task)
    ) {
      return;
    }
    this.#queue.push({
      kind: event.kind,
      taskId: event.task,
      ...(event.tool ? { tool: event.tool } : {}),
    });
    void this.#openNext();
  }

  onAssistantSaid(event: { startMs?: number; endMs?: number; line?: string }): void {
    const asksNow = event.line === undefined || event.line === this.#active?.promptText;
    if (
      typeof event.startMs === "number" &&
      typeof event.endMs === "number" &&
      Number.isFinite(event.startMs) &&
      Number.isFinite(event.endMs) &&
      event.endMs >= event.startMs
    ) {
      this.#assistantRanges.push({ startMs: event.startMs, endMs: event.endMs });
      if (this.#assistantRanges.length > MAX_ASSISTANT_RANGES) {
        this.#assistantRanges.shift();
      }
      if (this.#active && asksNow) {
        this.#active.promptSpoken = true;
        this.#active.promptSpeechEndMs = Math.max(
          this.#active.promptSpeechEndMs ?? event.endMs,
          event.endMs,
        );
      }
      return;
    }
    if (this.#active && asksNow) {
      this.#active.promptSpoken = true;
    }
  }

  onInterrupted(): void {
    const prompt = this.#active;
    if (!prompt || prompt.deciding) return;
    prompt.promptCutOff = prompt.promptSpeechEndMs === null;
    if (prompt.promptCutOff) prompt.promptSpoken = false;
  }

  #ask(prompt: ActiveVoicePrompt, text: string): void {
    prompt.promptText = scrubAndClamp(text);
    prompt.promptCutOff = false;
    prompt.promptSpoken = false;
    prompt.promptSpeechEndMs = null;
    this.#host.say(prompt.promptText, this.#host.activeDelegationId());
  }

  onOwnerHeard(
    event: { delta: string; startMs?: number; endMs?: number },
    captionLineId: string | null,
  ): boolean {
    const prompt = this.#active;
    if (!prompt || prompt.deciding) return false;
    prompt.ownerChunks.push({
      text: event.delta,
      startMs: event.startMs,
      endMs: event.endMs,
    });
    if (captionLineId && !prompt.ownerLineIds.includes(captionLineId)) {
      prompt.ownerLineIds.push(captionLineId);
    }
    this.#scheduleQuietCheck(prompt);
    return true;
  }

  onNeedsWork(delegationId: string): boolean {
    const prompt = this.#active;
    if (!prompt) return false;
    prompt.suppressedDelegationId = delegationId;
    return true;
  }

  #clearQuietTimer(): void {
    if (this.#quietTimer) {
      clearTimeout(this.#quietTimer);
      this.#quietTimer = undefined;
    }
  }

  #scheduleQuietCheck(prompt: ActiveVoicePrompt): void {
    this.#clearQuietTimer();
    this.#quietTimer = setTimeout(() => {
      this.#quietTimer = undefined;
      if (this.#active !== prompt || prompt.deciding || !this.#host.isAlive()) return;
      void this.#settleUtterance(prompt).catch((error: unknown) => {
        logger.warn({ error, callId: this.#host.callId }, "Calls: voice prompt handling failed");
      });
    }, this.#host.approvalQuietMs);
    this.#quietTimer.unref?.();
  }

  async #openNext(): Promise<void> {
    if (this.#opening || this.#active !== null || !this.#host.isAlive()) return;
    this.#opening = true;
    try {
      while (this.#active === null && this.#queue.length > 0 && this.#host.isAlive()) {
        const next = this.#queue.shift()!;
        const chat = await this.#host.runtime.readChat(
          conversationRef(this.#host.conversationId()),
        );
        if (!this.#host.isAlive()) return;
        const call = chat.messages
          .flatMap((message) => message.toolCalls ?? [])
          .find((entry) => entry.taskId === next.taskId);
        if (!call) continue;

        if (next.kind === "approval") {
          if (call.status !== "awaiting_approval") continue;
          const realName = gatedCall(call).name;
          const toolInfo = findToolInfo(this.#host.runtime, realName);
          const approveByVoice = readCallSettings().approveByVoice;
          const eligibility = checkVoiceApprovalEligibility({ approveByVoice, call, toolInfo });
          if (!eligibility.eligible) {
            this.#screenTaskId = next.taskId;
            this.#host.setActivity("Waiting for approval on screen");
            this.#host.setPrompt({
              kind: "approval",
              taskId: next.taskId,
              title: eligibility.askLabel,
              detail: null,
              voiceAllowed: false,
            });
            this.#host.say(
              `I need your approval to ${eligibility.askLabel}. Please answer on screen.`,
              this.#host.activeDelegationId(),
            );
            continue;
          }
          this.#screenTaskId = null;
          this.#active = {
            kind: "approval",
            taskId: next.taskId,
            toolName: eligibility.toolName,
            askLabel: eligibility.askLabel,
            intent: eligibility.intent,
            actionClass: eligibility.actionClass,
            promptText: "",
            promptCutOff: false,
            promptSpoken: false,
            promptSpeechEndMs: null,
            ownerChunks: [],
            ownerLineIds: [],
            clarifyCount: 0,
            suppressedDelegationId: undefined,
            deciding: false,
          };
          this.#host.setActivity("Waiting for approval");
          this.#host.setPrompt({
            kind: "approval",
            taskId: next.taskId,
            title: eligibility.askLabel,
            detail: eligibility.intent,
            voiceAllowed: true,
          });
          const promptText = eligibility.intent
            ? `I need your approval to ${eligibility.askLabel}: ${eligibility.intent}. Should I go ahead?`
            : `I need your approval to ${eligibility.askLabel}. Should I go ahead?`;
          this.#ask(this.#active, promptText);
          return;
        }

        if (call.status !== "awaiting_answer") continue;
        const questions = call.questions ?? [];
        if (questions.length !== 1) {
          this.#screenTaskId = next.taskId;
          this.#host.setActivity("Has a question on screen");
          this.#host.setPrompt({
            kind: "question",
            taskId: next.taskId,
            title: questions[0]?.question ?? "Question",
            detail: questions.length > 1 ? `${questions.length} questions on screen` : null,
            voiceAllowed: false,
          });
          this.#host.say(
            questions.length > 1
              ? `I have ${questions.length} questions for you. Please answer them on screen.`
              : "I have a question for you. Please answer it on screen.",
            this.#host.activeDelegationId(),
          );
          continue;
        }
        const question = questions[0]!;
        this.#screenTaskId = null;
        this.#active = {
          kind: "question",
          taskId: next.taskId,
          question,
          promptText: "",
          promptCutOff: false,
          promptSpoken: false,
          promptSpeechEndMs: null,
          ownerChunks: [],
          ownerLineIds: [],
          suppressedDelegationId: undefined,
          deciding: false,
        };
        this.#host.setActivity("Waiting for your answer");
        this.#host.setPrompt({
          kind: "question",
          taskId: next.taskId,
          title: scrubAndClamp(question.question, 160),
          detail: question.options?.length
            ? question.options.map((option) => option.label).join(", ")
            : null,
          voiceAllowed: true,
        });
        this.#ask(this.#active, buildQuestionPrompt(question));
        return;
      }
    } finally {
      this.#opening = false;
    }
  }

  async #settleUtterance(prompt: ActiveVoicePrompt): Promise<void> {
    const chunks = prompt.ownerChunks.splice(0);
    const lineIds = prompt.ownerLineIds.splice(0);
    const utterance = chunks
      .map((chunk) => chunk.text)
      .join("")
      .trim();
    if (!utterance) return;

    const timing = verifyOwnerTiming({
      promptSpoken: prompt.promptSpoken,
      promptSpeechEndMs: prompt.promptSpeechEndMs,
      assistantRanges: this.#assistantRanges,
      ownerChunks: chunks,
    });

    if (!timing.ok && prompt.promptCutOff && isHushCommand(utterance)) {
      this.#host.markLinesHandled(lineIds);
      return;
    }

    if (prompt.kind === "question") {
      if (!timing.ok) {
        this.#host.markLinesHandled(lineIds);
        if (prompt.promptCutOff) this.#ask(prompt, prompt.promptText);
        return;
      }
      this.#host.markLinesHandled(lineIds);
      prompt.deciding = true;
      await this.#submitQuestionAnswer(prompt, utterance);
      return;
    }

    const parsed = parseApprovalUtterance(utterance);
    if (parsed === "yes" || parsed === "no") {
      this.#host.markLinesHandled(lineIds);
      if (!timing.ok) {
        if (prompt.promptCutOff) this.#ask(prompt, prompt.promptText);
        return;
      }
      prompt.deciding = true;
      await this.#decideApproval(prompt, parsed === "yes" ? "approved" : "denied");
      return;
    }

    if (parsed === "unclear") {
      this.#host.markLinesHandled(lineIds);
      if (!timing.ok) {
        if (prompt.promptCutOff) this.#ask(prompt, prompt.promptText);
        return;
      }
      if (prompt.clarifyCount === 0) {
        prompt.clarifyCount = 1;
        this.#ask(prompt, "Sorry, I need a clear yes or no. Say yes to approve, or no to decline.");
        return;
      }
      if (this.#active === prompt) this.#active = null;
      this.#screenTaskId = prompt.taskId;
      this.#host.setActivity("Waiting for approval on screen");
      this.#host.setPrompt({
        kind: "approval",
        taskId: prompt.taskId,
        title: prompt.askLabel,
        detail: prompt.intent,
        voiceAllowed: false,
      });
      this.#host.say("Please answer that one on screen.", this.#host.activeDelegationId());
      void this.#openNext();
      return;
    }

    if (!timing.ok && timing.reason !== "missing_timing" && !prompt.promptCutOff) {
      return;
    }
    const delegationId = prompt.suppressedDelegationId;
    prompt.suppressedDelegationId = undefined;
    this.#host.markLinesHandled(lineIds);
    await this.#host.submitOwnerMessage(utterance, delegationId);
  }

  async #decideApproval(
    prompt: ActiveApprovalPrompt,
    decision: "approved" | "denied",
  ): Promise<void> {
    if (!this.#host.isAlive() || this.#active !== prompt) return;
    const chat = await openBotChat(this.#host.botId, this.#host.runtime);
    if (!this.#host.isAlive() || this.#active !== prompt) return;
    const state = await chat.read();
    if (!this.#host.isAlive() || this.#active !== prompt) return;
    const call = state.messages
      .flatMap((message) => message.toolCalls ?? [])
      .find((entry) => entry.taskId === prompt.taskId);
    if (!call) {
      if (this.#active === prompt) {
        this.#active = null;
        this.#host.setPrompt(null);
      }
      void this.#openNext();
      return;
    }
    const toolInfo = findToolInfo(this.#host.runtime, gatedCall(call).name);
    const approveByVoice = readCallSettings().approveByVoice;
    const eligibility = checkVoiceApprovalEligibility({ approveByVoice, call, toolInfo });
    if (!eligibility.eligible) {
      if (this.#active === prompt) {
        this.#active = null;
        this.#host.setPrompt(null);
      }
      void this.#openNext();
      return;
    }
    try {
      await chat.decide(prompt.taskId, { decision }, { kind: "owner", userId: this.#host.userId });
    } catch (error) {
      if (isNotPendingError(error)) {
        if (this.#active === prompt) {
          this.#active = null;
          this.#host.setPrompt(null);
        }
        void this.#openNext();
        return;
      }
      throw error;
    }
    if (!this.#host.isAlive()) return;
    logger.info(
      {
        callId: this.#host.callId,
        taskId: prompt.taskId,
        tool: prompt.toolName,
        decision,
        via: "voice",
      },
      "Voice call approval decided by voice",
    );
    this.#host.recordVoiceDecision(
      `${decision === "approved" ? "Approved" : "Declined"} ${prompt.askLabel} by voice`,
    );
    if (this.#active === prompt) {
      this.#active = null;
      this.#host.setPrompt(null);
    }
    this.#host.say(
      decision === "approved" ? "Approved." : "Okay, I cancelled that.",
      this.#host.activeDelegationId(),
    );
    void this.#openNext();
  }

  async #submitQuestionAnswer(prompt: ActiveQuestionPrompt, utterance: string): Promise<void> {
    if (!this.#host.isAlive() || this.#active !== prompt) return;
    const chat = await openBotChat(this.#host.botId, this.#host.runtime);
    if (!this.#host.isAlive() || this.#active !== prompt) return;
    const answer = buildOwnerAnswer(prompt.question, utterance);
    try {
      await chat.answer(prompt.taskId, [answer], "The owner (by voice)");
    } catch (error) {
      if (isNotPendingError(error)) {
        if (this.#active === prompt) {
          this.#active = null;
          this.#host.setPrompt(null);
        }
        void this.#openNext();
        return;
      }
      throw error;
    }
    if (!this.#host.isAlive()) return;
    if (this.#active === prompt) {
      this.#active = null;
      this.#host.setPrompt(null);
    }
    this.#host.say("Got it.", this.#host.activeDelegationId());
    void this.#openNext();
  }
}
