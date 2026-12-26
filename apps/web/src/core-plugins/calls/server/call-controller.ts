import { Boom, HttpError } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import type { AgentRuntime, ChatSubscription } from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import { errorText } from "@tiny-agents/std";
import {
  conversationRef,
  findBotRow,
  submitToBot,
  type BotWithLinks,
} from "../../../server/api/bots/bots.conversation";
import { touchBot } from "../../../server/api/bots/bots.service";
import { watchBot } from "../../../server/api/bots/bots.viewers";
import { featureOn } from "../../../server/api/options/features";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import { holdLiveAccess } from "../../../server/api/people/live-access";
import type { VoiceCallStatus } from "../../../shared/machines/voice-call";
import { getBotMemorySnapshot } from "../../memory/server/public";
import type {
  ActiveCallSnapshot,
  CallCaptionLine,
  CallStreamEvent,
  StartCallResult,
  VoiceCallEndReason,
} from "../contract";
import {
  applyChatEvents,
  applyWaitEvent,
  type ChatWatchSink,
  type ChatWatchState,
} from "./calls.observer";
import {
  callCostUsd,
  chosenOpenAiAccountId,
  eligibleOpenAiAccounts,
  readCallSettings,
  resolveOpenAiCallKey,
  spentTodayUsd,
} from "./calls.settings";
import { cleanupOpenCallRows, createCallRow, markCallEnded, markCallLive } from "./calls.store";
import {
  buildHistorySeed,
  buildSessionInstructions,
  buildSpokenContext,
  endReasonMessage,
  formatCallDuration,
  formatCallSummaryPost,
  scrubAndClamp,
} from "./calls.text";
import { VoiceLineError, type LineEvent, type OpenLine, type VoiceLine } from "./voice-line";

export interface CallTimings {
  handoffWaitMs: number;
  progressThrottleMs: number;
  statusNoteMs: number;
  idleMs: number;
  pageGoneMs: number;
  dailyWarningLeadMs: number;
  usageCheckMs: number;
}

const DEFAULT_TIMINGS: CallTimings = {
  handoffWaitMs: 700,
  progressThrottleMs: 4_000,
  statusNoteMs: 30_000,
  idleMs: 5 * 60_000,
  pageGoneMs: 30_000,
  dailyWarningLeadMs: 5_000,
  usageCheckMs: 15_000,
};

const MAX_SEEN_EVENTS = 2_000;
const MAX_CAPTIONS_IN_SNAPSHOT = 80;

interface ActiveCall extends ChatWatchState {
  botId: string;
  botName: string;
  userId: number;
  status: VoiceCallStatus;
  startedAt: number;
  line: OpenLine;
  transcript: CallCaptionLine[];
  captionSeq: number;
  handedOffIndex: number;
  handoffSeq: number;
  activeDelegationId: string | undefined;
  pendingDelegationId: string | undefined;
  seenEvents: Set<string>;
  activity: string | null;
  warning: string | null;
  botBusy: boolean;
  runStartedAt: number;
  reportedSeconds: number;
  standbySeconds: number;
  spentBeforeCallUsd: number;
  dailyLimitUsd: number;
  dailyWarningSent: boolean;
  chatSub: ChatSubscription | undefined;
  offLine: () => void;
  offWait: () => void;
  stopWatchingBot: () => void;
  releaseLiveAccess: () => void;
  handoffTimer: ReturnType<typeof setTimeout> | undefined;
  statusTimer: ReturnType<typeof setInterval> | undefined;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
  pageGoneTimer: ReturnType<typeof setTimeout> | undefined;
  usageTimer: ReturnType<typeof setInterval> | undefined;
  dailyLimitTimer: ReturnType<typeof setTimeout> | undefined;
  ending: Promise<void> | null;
}

export interface CallControllerDeps {
  voiceLine: VoiceLine;
  runtime: AgentRuntime;
  channel: Channel;
  resolveKey?: (providerId: string) => Promise<string | undefined>;
  timeZone?: () => string;
  now?: () => number;
  timings?: Partial<CallTimings>;
  requireFeatureFlag?: boolean;
}

function toHttpError(error: unknown): unknown {
  if (!(error instanceof VoiceLineError)) return error;
  return new HttpError(error.status, error.message, undefined, error.code);
}

export class CallController {
  readonly #voiceLine: VoiceLine;
  readonly #runtime: AgentRuntime;
  readonly #channel: Channel;
  readonly #resolveKey: ((providerId: string) => Promise<string | undefined>) | undefined;
  readonly #timeZone: () => string;
  readonly #now: () => number;
  readonly #timings: CallTimings;
  readonly #requireFeatureFlag: boolean;
  readonly #subscribers = new Set<(event: CallStreamEvent) => void>();
  #active: ActiveCall | null = null;
  #starting = false;

  constructor(deps: CallControllerDeps) {
    this.#voiceLine = deps.voiceLine;
    this.#runtime = deps.runtime;
    this.#channel = deps.channel;
    this.#resolveKey = deps.resolveKey;
    this.#timeZone = deps.timeZone ?? ownerTimeZone;
    this.#now = deps.now ?? (() => Date.now());
    this.#timings = { ...DEFAULT_TIMINGS, ...deps.timings };
    this.#requireFeatureFlag = deps.requireFeatureFlag ?? true;
  }

  activeSummary(): { callId: string; botId: string; botName: string } | null {
    if (!this.#active) return null;
    return {
      callId: this.#active.callId,
      botId: this.#active.botId,
      botName: this.#active.botName,
    };
  }

  snapshot(): ActiveCallSnapshot | null {
    const active = this.#active;
    if (!active) return null;
    return {
      callId: active.callId,
      botId: active.botId,
      botName: active.botName,
      status: active.status,
      startedAt: active.startedAt,
      activity: active.activity,
      captions: active.transcript.slice(-MAX_CAPTIONS_IN_SNAPSHOT),
      warning: active.warning,
    };
  }

  spentTodayUsd(): number {
    const stored = spentTodayUsd(this.#timeZone(), this.#now());
    const active = this.#active;
    if (!active) return stored;
    const elapsed = this.#activeSecondsOf(active);
    return Math.round((stored + callCostUsd(elapsed, active.standbySeconds)) * 10_000) / 10_000;
  }

  subscribe(listener: (event: CallStreamEvent) => void): () => void {
    this.#subscribers.add(listener);
    if (this.#active?.pageGoneTimer) {
      clearTimeout(this.#active.pageGoneTimer);
      this.#active.pageGoneTimer = undefined;
    }
    listener({ type: "snapshot", call: this.snapshot() });
    return () => {
      this.#subscribers.delete(listener);
      this.#maybeStartPageGoneTimer();
    };
  }

  async cleanupStaleSessions(): Promise<number> {
    return cleanupOpenCallRows({
      voiceLine: this.#voiceLine,
      resolveKey: this.#resolveKey,
      now: this.#now,
    });
  }

  async startCall(input: {
    botId: string;
    offer: string;
    userId: number;
    replaceCurrent?: boolean;
  }): Promise<StartCallResult> {
    if (this.#requireFeatureFlag && !featureOn("voiceCalls")) {
      throw Boom.conflict("Turn on Voice calls in Settings → Features.", undefined, "FEATURE_OFF");
    }
    if (this.#starting) {
      throw Boom.conflict(
        "A call is already connecting. Wait a moment and try again.",
        undefined,
        "ALREADY_ON_CALL",
      );
    }
    const existing = this.#active;
    if (existing && !input.replaceCurrent) {
      throw Boom.conflict(
        `Already on a call with ${existing.botName}. End it first or switch calls.`,
        { callId: existing.callId, botId: existing.botId, botName: existing.botName },
        "ALREADY_ON_CALL",
      );
    }
    const bot = await findBotRow(input.botId);
    if ((bot.guests?.length ?? 0) > 0) {
      throw Boom.forbidden(
        "Voice calls are disabled on bots shared with guests.",
        undefined,
        "SHARED_BOT",
      );
    }
    const settings = readCallSettings();
    const accountId = chosenOpenAiAccountId(settings, eligibleOpenAiAccounts());
    if (!accountId) {
      throw Boom.conflict(
        "Pick an OpenAI account with a saved API key in Settings → Features.",
        undefined,
        "NO_ACCOUNT",
      );
    }
    const apiKey = await resolveOpenAiCallKey(accountId, this.#resolveKey);
    if (!apiKey) {
      throw Boom.conflict(
        "Could not read the saved OpenAI key. Check Settings → Models.",
        undefined,
        "ACCOUNT_LOCKED",
      );
    }
    const tz = this.#timeZone();
    const spentBefore = spentTodayUsd(tz, this.#now());
    if (spentBefore >= settings.dailyLimitUsd) {
      throw Boom.conflict(
        `You reached your $${settings.dailyLimitUsd.toFixed(2)} daily voice call limit. Raise it in Settings → Features or try again tomorrow.`,
        undefined,
        "DAILY_LIMIT",
      );
    }

    this.#starting = true;
    try {
      if (this.#active && input.replaceCurrent) {
        await this.hangUp("owner_hangup");
      }
      return await this.#openCall({
        bot,
        offer: input.offer,
        userId: input.userId,
        apiKey,
        voice: settings.voice,
        speechEagerness: settings.speechEagerness,
        spentBefore,
        dailyLimitUsd: settings.dailyLimitUsd,
        tz,
      });
    } finally {
      this.#starting = false;
    }
  }

  async #openCall(input: {
    bot: BotWithLinks;
    offer: string;
    userId: number;
    apiKey: string;
    voice: ReturnType<typeof readCallSettings>["voice"];
    speechEagerness: ReturnType<typeof readCallSettings>["speechEagerness"];
    spentBefore: number;
    dailyLimitUsd: number;
    tz: string;
  }): Promise<StartCallResult> {
    const startedAt = this.#now();
    const callId = createCallRow({
      botId: input.bot.id,
      conversationId: input.bot.conversationId,
      startedAt,
    });

    const convRef = conversationRef(input.bot.conversationId);
    const chat = await this.#runtime.readChat(convRef);
    const memory = input.bot.memoryEnabled
      ? getBotMemorySnapshot(input.bot.id, input.bot.conversationId)
      : null;
    const persona = buildSessionInstructions({
      botName: input.bot.name,
      botDescription: input.bot.description,
      botSystemPrompt: input.bot.systemPrompt,
      timeZone: input.tz,
      now: startedAt,
      memory,
    });
    const history = buildHistorySeed(chat.messages);

    let line: OpenLine;
    try {
      line = await this.#voiceLine.open({
        offer: input.offer,
        persona,
        history,
        voice: input.voice,
        speechEagerness: input.speechEagerness,
        apiKey: input.apiKey,
      });
    } catch (error) {
      markCallEnded({ callId, endedAt: this.#now(), endReason: "line_error" });
      throw toHttpError(error);
    }

    markCallLive(callId, line.sessionId);

    const active: ActiveCall = {
      callId,
      botId: input.bot.id,
      botName: input.bot.name,
      conversationId: input.bot.conversationId,
      userId: input.userId,
      status: "live",
      startedAt,
      line,
      transcript: [],
      captionSeq: 0,
      handedOffIndex: 0,
      handoffSeq: 0,
      activeDelegationId: undefined,
      pendingDelegationId: undefined,
      seenEvents: new Set(),
      activity: null,
      warning: null,
      botBusy: chat.busy,
      runStartedAt: startedAt,
      stepCount: 0,
      lastStepLabel: null,
      lastProgressNoteAt: 0,
      reportedSeconds: 0,
      standbySeconds: 0,
      spentBeforeCallUsd: input.spentBefore,
      dailyLimitUsd: input.dailyLimitUsd,
      dailyWarningSent: false,
      baselineMessageIds: new Set(),
      baselineLoaded: false,
      messages: new Map(),
      seenToolCalls: new Set(),
      announcedUnanswered: new Set(),
      replies: new Map(),
      pendingLiveTransfer: null,
      chatSub: undefined,
      offLine: () => {},
      offWait: () => {},
      stopWatchingBot: () => {},
      releaseLiveAccess: () => {},
      handoffTimer: undefined,
      statusTimer: undefined,
      idleTimer: undefined,
      pageGoneTimer: undefined,
      usageTimer: undefined,
      dailyLimitTimer: undefined,
      ending: null,
    };

    const sink = this.#watchSink(active);
    this.#active = active;
    active.stopWatchingBot = watchBot(input.bot.id);
    active.releaseLiveAccess = holdLiveAccess({ userId: input.userId, botId: input.bot.id }, () => {
      if (this.#active === active) void this.hangUp("signed_out");
    });
    active.offLine = line.onEvent((event) => this.#onLineEvent(active, event));
    active.offWait = this.#runtime.onWait((event) => {
      if (!active.ending && this.#active === active) {
        applyWaitEvent(active, event, this.#runtime, sink);
      }
    });
    try {
      active.chatSub = await this.#runtime.watchChat(convRef, (events) => {
        if (!active.ending && this.#active === active) {
          applyChatEvents(active, events, this.#runtime, sink);
        }
      });
    } catch (error) {
      await this.#endCall(active, "line_error");
      throw error;
    }

    if (active.botBusy) this.#startStatusTimer(active);
    else this.#resetIdleTimer(active);
    this.#maybeStartPageGoneTimer();
    active.usageTimer = setInterval(
      () => this.#checkDailyLimit(active),
      this.#timings.usageCheckMs,
    );
    active.usageTimer.unref?.();

    this.#broadcast({ type: "snapshot", call: this.snapshot() });
    return {
      callId,
      botId: input.bot.id,
      botName: input.bot.name,
      answer: line.answer,
      startedAt,
    };
  }

  async hangUp(
    reason: VoiceCallEndReason = "owner_hangup",
    callId?: string,
  ): Promise<string | null> {
    const active = this.#active;
    if (!active) return null;
    if (callId && active.callId !== callId) return null;
    await this.#endCall(active, reason);
    return active.callId;
  }

  async stop(): Promise<void> {
    if (this.#active) await this.#endCall(this.#active, "server_restart");
  }

  #watchSink(active: ActiveCall): ChatWatchSink {
    return {
      say: (text, about) => this.#sayLine(active, text, about),
      note: (text, about) => this.#noteLine(active, text, about),
      setActivity: (activity) => this.#setActivity(active, activity),
      setBusy: (busy) => this.#setBusy(active, busy),
      pauseIdle: () => this.#clearIdleTimer(active),
      onWaitCleared: () => {
        if (!this.#hasPendingWork(active)) {
          this.#setActivity(active, null);
          this.#resetIdleTimer(active);
        }
      },
      now: this.#now,
      progressThrottleMs: this.#timings.progressThrottleMs,
    };
  }

  #sayLine(active: ActiveCall, text: string, about?: string): void {
    const clean = scrubAndClamp(text);
    if (!clean || active.ending) return;
    active.line.say(clean, about);
  }

  #noteLine(active: ActiveCall, text: string, about?: string): void {
    const clean = scrubAndClamp(text);
    if (!clean || active.ending) return;
    active.line.note(clean, about);
  }

  #onLineEvent(active: ActiveCall, event: LineEvent): void {
    if (active.ending || this.#active !== active) return;
    if (event.eventId) {
      if (active.seenEvents.has(event.eventId)) return;
      active.seenEvents.add(event.eventId);
      if (active.seenEvents.size > MAX_SEEN_EVENTS) {
        const first = active.seenEvents.values().next().value;
        if (first !== undefined) active.seenEvents.delete(first);
      }
    }
    switch (event.type) {
      case "heard":
        this.#appendCaption(active, "owner", event.delta);
        this.#resetIdleTimer(active);
        return;
      case "said":
        this.#appendCaption(active, "assistant", event.delta);
        this.#resetIdleTimer(active);
        return;
      case "needsWork":
        this.#scheduleHandoff(active, event.delegationId);
        this.#resetIdleTimer(active);
        return;
      case "usage":
        active.reportedSeconds = Math.max(active.reportedSeconds, Math.ceil(event.seconds));
        this.#checkDailyLimit(active);
        return;
      case "closed":
        if (typeof event.seconds === "number") {
          active.reportedSeconds = Math.max(active.reportedSeconds, Math.ceil(event.seconds));
        }
        void this.#endCall(active, "line_closed");
        return;
      case "error":
        logger.warn(
          { callId: active.callId, code: event.code, message: event.message },
          "Voice line error",
        );
        void this.#endCall(active, "line_error");
        return;
      default:
        return;
    }
  }

  #appendCaption(active: ActiveCall, speaker: "owner" | "assistant", delta: string): void {
    if (!delta) return;
    const last = active.transcript.at(-1);
    const canExtend =
      last !== undefined &&
      last.speaker === speaker &&
      (speaker === "assistant" || active.transcript.length - 1 >= active.handedOffIndex);
    if (canExtend) {
      last.text += delta;
      this.#broadcast({ type: "caption", callId: active.callId, line: { ...last } });
      return;
    }
    const line: CallCaptionLine = {
      id: `c${++active.captionSeq}`,
      speaker,
      text: delta,
      at: this.#now(),
    };
    active.transcript.push(line);
    this.#broadcast({ type: "caption", callId: active.callId, line: { ...line } });
  }

  #scheduleHandoff(active: ActiveCall, delegationId: string): void {
    active.pendingDelegationId = delegationId;
    if (active.handoffTimer) clearTimeout(active.handoffTimer);
    active.handoffTimer = setTimeout(() => {
      active.handoffTimer = undefined;
      void this.#runHandoff(active, active.pendingDelegationId ?? delegationId).catch(
        (error: unknown) => {
          logger.warn({ error, callId: active.callId }, "Voice call hand-off failed");
          this.#sayLine(
            active,
            `I couldn't pass that along: ${errorText(error)}`,
            active.activeDelegationId,
          );
        },
      );
    }, this.#timings.handoffWaitMs);
    active.handoffTimer.unref?.();
  }

  async #runHandoff(active: ActiveCall, delegationId: string): Promise<void> {
    if (active.ending || this.#active !== active) return;
    const recent = active.transcript.slice(active.handedOffIndex);
    const ownerWords = recent
      .filter((line) => line.speaker === "owner")
      .map((line) => line.text.trim())
      .filter(Boolean)
      .join(" ")
      .trim();
    if (!ownerWords) {
      this.#sayLine(
        active,
        "I didn't catch that. Could you repeat what you want me to do?",
        delegationId,
      );
      return;
    }
    const context = buildSpokenContext(recent);
    active.handedOffIndex = active.transcript.length;
    active.activeDelegationId = delegationId;
    this.#setActivity(active, "Thinking…");
    const requestId = `call:${active.callId}:handoff:${++active.handoffSeq}`;
    await submitToBot(
      active.botId,
      {
        requestId,
        text: ownerWords,
        whenBusy: "steer",
        spoken: { context },
      },
      this.#runtime,
    );
    await touchBot(active.botId, ownerWords);
  }

  #hasPendingWork(active: ActiveCall): boolean {
    const convRef = conversationRef(active.conversationId);
    return (
      active.botBusy ||
      this.#runtime.pendingApprovals(convRef) > 0 ||
      this.#runtime.pendingQuestions(convRef) > 0
    );
  }

  #setBusy(active: ActiveCall, busy: boolean): void {
    if (active.botBusy === busy) return;
    active.botBusy = busy;
    if (busy) {
      active.runStartedAt = this.#now();
      active.stepCount = 0;
      active.lastStepLabel = null;
      this.#clearIdleTimer(active);
      this.#startStatusTimer(active);
      if (!active.activity) this.#setActivity(active, "Working…");
    } else {
      this.#clearStatusTimer(active);
      if (!this.#hasPendingWork(active)) {
        this.#setActivity(active, null);
        this.#resetIdleTimer(active);
      }
    }
  }

  #startStatusTimer(active: ActiveCall): void {
    this.#clearStatusTimer(active);
    active.statusTimer = setInterval(() => {
      if (active.ending || this.#active !== active || !active.botBusy) return;
      const elapsedSec = Math.max(1, Math.round((this.#now() - active.runStartedAt) / 1000));
      const elapsed = formatCallDuration(elapsedSec);
      const steps =
        active.stepCount > 0
          ? `, ${active.stepCount} ${active.stepCount === 1 ? "step" : "steps"}`
          : "";
      const last = active.lastStepLabel ? `, last step: ${active.lastStepLabel}` : "";
      this.#noteLine(
        active,
        `Still working (${elapsed} elapsed${steps}${last}).`,
        active.activeDelegationId,
      );
    }, this.#timings.statusNoteMs);
    active.statusTimer.unref?.();
  }

  #clearStatusTimer(active: ActiveCall): void {
    if (active.statusTimer) {
      clearInterval(active.statusTimer);
      active.statusTimer = undefined;
    }
  }

  #clearIdleTimer(active: ActiveCall): void {
    if (active.idleTimer) {
      clearTimeout(active.idleTimer);
      active.idleTimer = undefined;
    }
  }

  #resetIdleTimer(active: ActiveCall): void {
    this.#clearIdleTimer(active);
    if (active.ending || this.#hasPendingWork(active)) return;
    active.idleTimer = setTimeout(() => {
      active.idleTimer = undefined;
      if (active.ending || this.#active !== active) return;
      if (this.#hasPendingWork(active)) return;
      void this.#endCall(active, "idle");
    }, this.#timings.idleMs);
    active.idleTimer.unref?.();
  }

  #maybeStartPageGoneTimer(): void {
    const active = this.#active;
    if (!active || active.ending || this.#subscribers.size > 0 || active.pageGoneTimer) return;
    active.pageGoneTimer = setTimeout(() => {
      active.pageGoneTimer = undefined;
      if (this.#active === active && this.#subscribers.size === 0) {
        void this.#endCall(active, "page_gone");
      }
    }, this.#timings.pageGoneMs);
    active.pageGoneTimer.unref?.();
  }

  #activeSecondsOf(active: ActiveCall): number {
    const wall = Math.max(0, Math.ceil((this.#now() - active.startedAt) / 1000));
    return Math.max(active.reportedSeconds, wall);
  }

  #checkDailyLimit(active: ActiveCall): void {
    if (active.ending || this.#active !== active) return;
    const elapsed = this.#activeSecondsOf(active);
    const total = active.spentBeforeCallUsd + callCostUsd(elapsed, active.standbySeconds);
    if (total < active.dailyLimitUsd) return;
    if (!active.dailyWarningSent) {
      active.dailyWarningSent = true;
      const warning = `Daily voice call limit ($${active.dailyLimitUsd.toFixed(2)}) reached. Ending the call shortly.`;
      active.warning = warning;
      this.#broadcast({ type: "warning", callId: active.callId, message: warning });
      this.#sayLine(
        active,
        "We've reached your daily voice call spending limit, so I'm going to hang up in a moment.",
      );
      active.dailyLimitTimer = setTimeout(() => {
        active.dailyLimitTimer = undefined;
        if (this.#active === active) void this.#endCall(active, "daily_limit");
      }, this.#timings.dailyWarningLeadMs);
      active.dailyLimitTimer.unref?.();
    }
  }

  #setActivity(active: ActiveCall, activity: string | null): void {
    if (active.activity === activity) return;
    active.activity = activity;
    this.#broadcast({ type: "activity", callId: active.callId, activity });
  }

  #broadcast(event: CallStreamEvent): void {
    for (const listener of [...this.#subscribers]) {
      try {
        listener(event);
      } catch (error) {
        logger.warn({ error }, "Calls stream listener failed");
      }
    }
  }

  async #endCall(active: ActiveCall, reason: VoiceCallEndReason): Promise<void> {
    if (active.ending) return active.ending;
    const finish = (async () => {
      if (active.handoffTimer) clearTimeout(active.handoffTimer);
      this.#clearStatusTimer(active);
      this.#clearIdleTimer(active);
      if (active.pageGoneTimer) clearTimeout(active.pageGoneTimer);
      if (active.usageTimer) clearInterval(active.usageTimer);
      if (active.dailyLimitTimer) clearTimeout(active.dailyLimitTimer);
      active.offLine();
      active.offWait();
      active.stopWatchingBot();
      active.releaseLiveAccess();
      await active.chatSub?.stop().catch((error: unknown) => {
        logger.warn({ error, callId: active.callId }, "Calls: failed to stop chat watch");
      });
      await active.line.close().catch((error: unknown) => {
        logger.warn({ error, callId: active.callId }, "Calls: failed to close voice line");
      });

      const activeSeconds = this.#activeSecondsOf(active);
      const costUsd = callCostUsd(activeSeconds, active.standbySeconds);
      markCallEnded({
        callId: active.callId,
        endedAt: this.#now(),
        activeSeconds,
        standbySeconds: active.standbySeconds,
        costUsd,
        endReason: reason,
        transcript: active.transcript,
      });

      const unhandedLines = active.transcript.slice(active.handedOffIndex);
      const summary = formatCallSummaryPost({
        durationSeconds: activeSeconds,
        transcript: active.transcript,
        unhandedLines,
        endReason: reason,
      });
      await this.#channel
        .post({
          botId: active.botId,
          requestId: `call:${active.callId}:summary`,
          text: summary.text,
          context: summary.context,
        })
        .catch((error: unknown) => {
          logger.warn({ error, callId: active.callId }, "Calls: failed to post call summary row");
        });

      if (this.#active === active) this.#active = null;

      this.#broadcast({
        type: "ended",
        callId: active.callId,
        reason,
        message: endReasonMessage(reason),
      });
    })();
    active.ending = finish;
    return finish;
  }
}
