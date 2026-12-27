import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import type {
  AgentRuntime,
  ChatSubscription,
  ModelMessage,
  ModelRequest,
} from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import { errorText } from "@tiny-agents/std";
import { conversationRef, findBotRow } from "../../../server/api/bots/bots.conversation";
import { onBotChatEvent } from "../../../server/api/bots/bots.events";
import { watchBot } from "../../../server/api/bots/bots.viewers";
import { createSideCaller, type SideCaller } from "../../../server/api/bots/side-call";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import { holdLiveAccess } from "../../../server/api/people/live-access";
import { getBotMemorySnapshot } from "../../memory/server/public";
import type {
  ActiveCallPrompt,
  ActiveCallSnapshot,
  ActiveCallSummary,
  CallStreamEvent,
  RedialCallResult,
  StartCallResult,
  VoiceCallEndReason,
} from "../contract";
import { voiceCallMachine } from "../machine";
import {
  appendCallCaption,
  botExists,
  callSnapshot,
  callSummary,
  callUsageSeconds,
  DEFAULT_TIMINGS,
  MAX_SEEN_EVENTS,
  queuePendingSpeech,
  readTokenVersion,
  recentLinesForModel,
  type ActiveCall,
  type CallTimings,
} from "./calls.active";
import { VoiceWaitManager } from "./calls.approvals";
import { buildOpeningBriefing } from "./calls.briefing";
import {
  postCallClosingSummary,
  runCallHandoff,
  submitOwnerWords,
  type HandoffHost,
} from "./calls.handoff";
import { applyChatEvents, freshChatWatch, type ChatWatchSink } from "./calls.observer";
import { admitCall, type AdmittedCall } from "./calls.admission";
import { holdLineAwake, waitsOnOwner, workRuns } from "./calls.busy";
import {
  clearRedialTimer,
  lineResult,
  performRedial,
  redialReasonForClose,
  startServerRedial,
  toHttpError,
} from "./calls.redial";
import {
  checkDailyLimit,
  clearIdleTimer,
  clearStatusTimer,
  handleAsleepEvent,
  handleAwakeEvent,
  noteOnLine,
  resetIdleTimer,
  sayOnLine,
  startStatusTimer,
  type StandbyHost,
} from "./calls.standby";
import { callCostUsd, callsEnabled, spentTodayUsd } from "./calls.settings";
import {
  cleanupOpenCallRows,
  createCallRecord,
  localDayKey,
  markCallEnded,
  markCallLive,
  saveCallUsage,
  updateCallConversation,
} from "./calls.store";
import {
  buildHistorySeed,
  buildModelCallNote,
  buildOpeningGreeting,
  buildSessionInstructions,
  endReasonMessage,
} from "./calls.text";
import type { LineEvent, OpenLine, VoiceLine } from "./voice-line";
import type { CallMediaTicket } from "./calls.ws";
import { relayMediaFor, voiceLineFor, type VoiceLines } from "./calls.lines";

export interface CallControllerDeps {
  voiceLine: VoiceLine;
  deepgramVoiceLine?: VoiceLine;
  issueMediaTicket?: (input: CallMediaTicket) => string;
  resolveDeepgramKey?: () => Promise<string | undefined>;
  runtime: AgentRuntime;
  channel: Channel;
  sideCaller?: SideCaller;
  resolveKey?: (providerId: string) => Promise<string | undefined>;
  timeZone?: () => string;
  now?: () => number;
  timings?: Partial<CallTimings>;
}

export class CallController {
  readonly #voiceLines: VoiceLines;
  readonly #issueMediaTicket: ((input: CallMediaTicket) => string) | undefined;
  readonly #resolveDeepgramKey: (() => Promise<string | undefined>) | undefined;
  readonly #runtime: AgentRuntime;
  readonly #channel: Channel;
  readonly #sideCaller: SideCaller;
  readonly #resolveKey: ((providerId: string) => Promise<string | undefined>) | undefined;
  readonly #timeZone: () => string;
  readonly #now: () => number;
  readonly #timings: CallTimings;
  readonly #subscribers = new Set<(event: CallStreamEvent) => void>();
  #active: ActiveCall | null = null;
  #starting = false;

  constructor(deps: CallControllerDeps) {
    this.#voiceLines = {
      openai: deps.voiceLine,
      ...(deps.deepgramVoiceLine ? { deepgram: deps.deepgramVoiceLine } : {}),
    };
    this.#issueMediaTicket = deps.issueMediaTicket;
    this.#resolveDeepgramKey = deps.resolveDeepgramKey;
    this.#runtime = deps.runtime;
    this.#channel = deps.channel;
    this.#sideCaller = deps.sideCaller ?? createSideCaller(deps.runtime);
    this.#resolveKey = deps.resolveKey;
    this.#timeZone = deps.timeZone ?? ownerTimeZone;
    this.#now = deps.now ?? (() => Date.now());
    this.#timings = { ...DEFAULT_TIMINGS, ...deps.timings };
  }

  activeSummary(): ActiveCallSummary | null {
    return callSummary(this.#active);
  }

  mediaFor(userId: number, callId: string) {
    return relayMediaFor(this.#active, userId, callId);
  }

  snapshot(): ActiveCallSnapshot | null {
    return callSnapshot(this.#active);
  }

  spentTodayUsd(): number {
    const active = this.#active;
    if (!active) return spentTodayUsd(this.#timeZone(), this.#now());
    const usage = callUsageSeconds(active, this.#now());
    const running = callCostUsd(
      usage.activeSeconds,
      usage.standbySeconds,
      active.settings.provider,
    );
    return Math.round((active.spentBeforeCallUsd + running) * 10_000) / 10_000;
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
      voiceLines: this.#voiceLines,
      resolveKey: this.#resolveKey,
    });
  }

  beforeModel(request: ModelRequest): { messages: readonly ModelMessage[] } | undefined {
    const active = this.#active;
    if (!active || active.ending || Number(active.conversationId) !== request.conversationId) {
      return undefined;
    }
    const note = buildModelCallNote(recentLinesForModel(active));
    return {
      messages: [
        ...request.messages,
        {
          role: "user",
          content: note,
          timestamp: this.#now(),
        },
      ],
    };
  }

  async redialCall(input: {
    callId: string;
    offer?: string;
    userId: number;
    reason?: "wake";
  }): Promise<RedialCallResult> {
    return performRedial(this.#active, input, this.#standbyHost());
  }

  #standbyHost(): StandbyHost {
    return {
      voiceLineFor: (provider) => voiceLineFor(this.#voiceLines, provider),
      ...(this.#issueMediaTicket
        ? {
            issueMediaTicket: (active: ActiveCall) =>
              this.#issueMediaTicket!({ userId: active.userId, callId: active.callId }),
          }
        : {}),
      runtime: this.#runtime,
      timings: this.#timings,
      now: this.#now,
      isCurrent: (active) => this.#active === active,
      broadcast: (event) => this.#broadcast(event),
      attachLine: (active, line) => {
        active.offLine = line.onEvent((event) => this.#onLineEvent(active, event));
        this.#holdLineAwake(active);
      },
      endCall: (active, reason) => this.#endCall(active, reason),
      waitsOnOwner: (active) => this.#waitsOnOwner(active),
      workRuns: (active) => this.#workRuns(active),
    };
  }

  async startCall(input: {
    botId: string;
    offer?: string;
    userId: number;
    replaceCurrent?: boolean;
  }): Promise<StartCallResult> {
    if (!callsEnabled()) {
      throw Boom.conflict("Turn on Voice calls in Settings → Features.", undefined, "FEATURE_OFF");
    }
    if (this.#starting) {
      throw Boom.conflict(
        "A call is already connecting. Wait a moment and try again.",
        undefined,
        "ALREADY_ON_CALL",
      );
    }
    this.#starting = true;
    try {
      return await this.#startCall(input);
    } finally {
      this.#starting = false;
    }
  }

  async #startCall(input: {
    botId: string;
    offer?: string;
    userId: number;
    replaceCurrent?: boolean;
  }): Promise<StartCallResult> {
    const existing = this.#active;
    if (existing && !input.replaceCurrent) {
      throw Boom.conflict(
        `Already on a call with ${existing.botName}. End it first or switch calls.`,
        { callId: existing.callId, botId: existing.botId, botName: existing.botName },
        "ALREADY_ON_CALL",
      );
    }
    const tz = this.#timeZone();
    const admitted = await admitCall({
      botId: input.botId,
      timeZone: tz,
      now: this.#now(),
      resolveKey: this.#resolveKey,
      ...(this.#resolveDeepgramKey ? { resolveDeepgramKey: this.#resolveDeepgramKey } : {}),
    });
    if (this.#active && input.replaceCurrent) {
      await this.hangUp("owner_hangup");
    }
    return this.#openCall({ ...admitted, offer: input.offer, userId: input.userId, tz });
  }

  async #openCall(
    input: AdmittedCall & {
      offer?: string;
      userId: number;
      tz: string;
    },
  ): Promise<StartCallResult> {
    const startedAt = this.#now();
    const convRef = conversationRef(input.bot.conversationId);
    const chat = await this.#runtime.readChat(convRef);
    const memory = input.bot.memoryEnabled
      ? getBotMemorySnapshot(input.bot.id, input.bot.conversationId)
      : null;
    const briefingLines = await buildOpeningBriefing({
      conversationId: input.bot.conversationId,
      runtime: this.#runtime,
    }).catch((error: unknown) => {
      logger.warn({ error, botId: input.bot.id }, "Calls: failed to load opening briefing");
      return [];
    });
    const persona = buildSessionInstructions({
      botName: input.bot.name,
      botDescription: input.bot.description,
      botSystemPrompt: input.bot.systemPrompt,
      timeZone: input.tz,
      now: startedAt,
      memory,
      briefingLines,
    });
    const history = buildHistorySeed(chat.messages);
    const provider = input.settings.provider;
    const callId = createCallRecord({
      botId: input.bot.id,
      conversationId: input.bot.conversationId,
      startedAt,
      dayKey: localDayKey(input.tz, startedAt),
      provider,
    });

    let line: OpenLine;
    try {
      line = await voiceLineFor(this.#voiceLines, provider).open({
        ...(input.offer ? { offer: input.offer } : {}),
        persona,
        history,
        ...(provider === "deepgram"
          ? { greeting: buildOpeningGreeting(input.bot.name, briefingLines) }
          : {}),
        voice: input.settings.voice,
        speechEagerness: input.settings.speechEagerness,
        thinkModel: input.settings.thinkModel,
        apiKey: input.apiKey,
      });
    } catch (error) {
      markCallEnded({ callId, costUsd: 0 });
      throw toHttpError(error);
    }

    if (!markCallLive(callId, line.sessionId)) {
      await line.close().catch((closeError: unknown) => {
        logger.debug({ error: closeError, callId }, "Calls: failed to close line after live move");
      });
      throw Boom.conflict("Call could not move to live state.");
    }

    const active: ActiveCall = {
      callId,
      botId: input.bot.id,
      botName: input.bot.name,
      botDescription: input.bot.description,
      botSystemPrompt: input.bot.systemPrompt,
      botModelId: input.bot.modelId,
      botMemoryEnabled: input.bot.memoryEnabled,
      tz: input.tz,
      apiKey: input.apiKey,
      settings: input.settings,
      conversationId: input.bot.conversationId,
      userId: input.userId,
      tokenVersion: readTokenVersion(input.userId),
      status: "live",
      startedAt,
      line,
      transcript: [],
      captionSeq: 0,
      handedOffIndex: 0,
      handledLineIds: new Set(),
      voiceDecisions: [],
      lastHandoffLines: [],
      handoffSeq: 0,
      activeDelegationId: undefined,
      pendingDelegationId: undefined,
      seenEvents: new Set(),
      activity: null,
      prompt: null,
      warning: null,
      botBusy: chat.busy,
      cancelRequested: false,
      runStartedAt: startedAt,
      waitManager: null as unknown as VoiceWaitManager,
      phaseMode: "active",
      phaseSince: startedAt,
      activeMs: 0,
      standbyMs: 0,
      priorSessionBilledSeconds: 0,
      currentSessionReportedSeconds: 0,
      spentBeforeCallUsd: input.spentBefore,
      dailyLimitUsd: input.settings.dailyLimitUsd,
      dailyWarningSent: false,
      pendingToSpeak: [],
      redialSeq: 0,
      redialAttempts: 0,
      redialStartedAt: null,
      redialReason: null,
      redialTimeoutTimer: undefined,
      ...freshChatWatch(),
      chatSub: undefined,
      offLine: () => {},
      offWait: () => {},
      offChatChange: () => {},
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

    active.waitManager = new VoiceWaitManager({
      callId,
      botId: input.bot.id,
      userId: input.userId,
      runtime: this.#runtime,
      approvalQuietMs: this.#timings.approvalQuietMs,
      conversationId: () => active.conversationId,
      activeDelegationId: () => active.activeDelegationId,
      isAlive: () => !active.ending && this.#active === active,
      say: (text, about) => this.#sayLine(active, text, about),
      setActivity: (activity) => this.#setActivity(active, activity),
      setPrompt: (prompt) => this.#setPrompt(active, prompt),
      onWaitAdded: () => resetIdleTimer(active, this.#standbyHost()),
      onWaitCleared: () => {
        if (this.#waitsOnOwner(active)) return;
        this.#setActivity(active, active.botBusy ? "Working…" : null);
        resetIdleTimer(active, this.#standbyHost());
      },
      markLinesHandled: (lineIds) => {
        for (const id of lineIds) active.handledLineIds.add(id);
        active.handedOffIndex = active.transcript.length;
      },
      recordVoiceDecision: (entry) => active.voiceDecisions.push(entry),
      submitOwnerMessage: (text, delegationId) =>
        submitOwnerWords(active, text, delegationId, this.#handoffHost()),
    });

    const sink = this.#watchSink(active);
    this.#active = active;
    active.stopWatchingBot = watchBot(input.bot.id);
    active.releaseLiveAccess = holdLiveAccess({ userId: input.userId, botId: input.bot.id }, () => {
      if (this.#active === active) {
        void this.hangUp(botExists(active.botId) ? "signed_out" : "bot_deleted");
      }
    });
    active.offLine = line.onEvent((event) => this.#onLineEvent(active, event));
    this.#holdLineAwake(active);
    active.offWait = this.#runtime.onWait((event) => {
      if (!active.ending && this.#active === active) {
        active.waitManager.onWaitEvent(event);
      }
    });
    active.offChatChange = onBotChatEvent(input.bot.id, (event) => {
      if (event.type !== "chat-changed" || active.ending) return;
      void this.#followNewChat(active, sink).catch((error: unknown) => {
        logger.warn({ error, callId }, "Calls: could not follow the bot's new chat");
        void this.#endCall(active, "line_error");
      });
    });
    try {
      active.chatSub = await this.#watchChat(active, sink);
    } catch (error) {
      await this.#endCall(active, "line_error");
      throw error;
    }

    const host = this.#standbyHost();
    if (active.botBusy) startStatusTimer(active, host);
    else resetIdleTimer(active, host);
    this.#maybeStartPageGoneTimer();
    active.usageTimer = setInterval(() => {
      if (active.ending || this.#active !== active) return;
      if (active.tokenVersion !== null && readTokenVersion(active.userId) !== active.tokenVersion) {
        void this.#endCall(active, "signed_out");
        return;
      }
      const usage = callUsageSeconds(active, this.#now());
      saveCallUsage(callId, {
        activeSeconds: usage.activeSeconds,
        standbySeconds: usage.standbySeconds,
        costUsd: callCostUsd(usage.activeSeconds, usage.standbySeconds, active.settings.provider),
      });
      checkDailyLimit(active, host);
    }, this.#timings.usageCheckMs);
    active.usageTimer.unref?.();

    this.#broadcast({ type: "snapshot", call: this.snapshot() });
    return {
      callId,
      botId: input.bot.id,
      botName: input.bot.name,
      answer: line.answer,
      transport: line.transport,
      ticket: lineResult(active, line, this.#standbyHost()).ticket,
      startedAt,
    };
  }

  #watchChat(active: ActiveCall, sink: ChatWatchSink): Promise<ChatSubscription> {
    const conversationId = active.conversationId;
    return this.#runtime.watchChat(conversationRef(conversationId), (events) => {
      if (active.ending || this.#active !== active) return;
      if (active.conversationId !== conversationId) return;
      applyChatEvents(active, events, this.#runtime, sink);
    });
  }

  async #followNewChat(active: ActiveCall, sink: ChatWatchSink): Promise<void> {
    const { conversationId } = await findBotRow(active.botId);
    if (active.ending || active.conversationId === conversationId) return;
    const left = active.chatSub;
    Object.assign(active, freshChatWatch(), { conversationId, chatSub: undefined });
    updateCallConversation(active.callId, conversationId);
    await left?.stop();
    this.#setBusy(active, false);
    this.#setActivity(active, null);
    const followed = await this.#watchChat(active, sink);
    if (active.ending) await followed.stop();
    else active.chatSub = followed;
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
      consumeCancelAnnouncement: () => {
        if (!active.cancelRequested) return false;
        active.cancelRequested = false;
        return true;
      },
      now: this.#now,
      progressThrottleMs: this.#timings.progressThrottleMs,
    };
  }

  #sayLine(active: ActiveCall, text: string, about?: string): void {
    sayOnLine(active, text, about, this.#standbyHost());
  }

  #noteLine(active: ActiveCall, text: string, about?: string): void {
    noteOnLine(active, text, about);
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
    const host = this.#standbyHost();
    switch (event.type) {
      case "heard": {
        const line = appendCallCaption(active, "owner", event.delta, this.#now());
        if (line) this.#broadcast({ type: "caption", callId: active.callId, line });
        active.waitManager.onOwnerHeard(event, line?.id ?? null);
        resetIdleTimer(active, host);
        return;
      }
      case "said": {
        const line = appendCallCaption(active, "assistant", event.delta, this.#now());
        if (line) this.#broadcast({ type: "caption", callId: active.callId, line });
        active.waitManager.onAssistantSaid(event);
        resetIdleTimer(active, host);
        return;
      }
      case "needsWork":
        if (active.waitManager.onNeedsWork(event.delegationId)) {
          resetIdleTimer(active, host);
          return;
        }
        this.#scheduleHandoff(active, event.delegationId);
        resetIdleTimer(active, host);
        return;
      case "asleep":
        handleAsleepEvent(active, host);
        return;
      case "awake":
        handleAwakeEvent(active, host);
        return;
      case "usage":
        active.currentSessionReportedSeconds = Math.max(
          active.currentSessionReportedSeconds,
          Math.ceil(event.seconds),
        );
        checkDailyLimit(active, host);
        return;
      case "closed":
        if (typeof event.seconds === "number") {
          active.currentSessionReportedSeconds = Math.max(
            active.currentSessionReportedSeconds,
            Math.ceil(event.seconds),
          );
        }
        queuePendingSpeech(active, active.line.undelivered());
        if (!startServerRedial(active, redialReasonForClose(event), host)) {
          void this.#endCall(active, "line_closed");
        }
        return;
      case "error":
        logger.warn(
          {
            callId: active.callId,
            ...(event.code ? { code: event.code } : {}),
            error: { name: "VoiceLineError", message: event.message },
          },
          "Voice line reported an error; the call goes on",
        );
        return;
      default:
        return;
    }
  }

  #handoffHost(): HandoffHost {
    return {
      runtime: this.#runtime,
      channel: this.#channel,
      sideCaller: this.#sideCaller,
      timings: this.#timings,
      now: this.#now,
      isCurrent: (active) => this.#active === active,
      workRuns: (active) => this.#workRuns(active),
      say: (active, text, about) => this.#sayLine(active, text, about),
      setActivity: (active, activity) => this.#setActivity(active, activity),
    };
  }

  #scheduleHandoff(active: ActiveCall, delegationId: string): void {
    active.pendingDelegationId = delegationId;
    if (active.handoffTimer) clearTimeout(active.handoffTimer);
    active.handoffTimer = setTimeout(() => {
      active.handoffTimer = undefined;
      void runCallHandoff(
        active,
        active.pendingDelegationId ?? delegationId,
        this.#handoffHost(),
      ).catch((error: unknown) => {
        logger.warn({ error, callId: active.callId }, "Voice call hand-off failed");
        this.#sayLine(
          active,
          `I couldn't pass that along: ${errorText(error)}`,
          active.activeDelegationId,
        );
      });
    }, this.#timings.handoffWaitMs);
    active.handoffTimer.unref?.();
  }

  #waitsOnOwner(active: ActiveCall): boolean {
    return waitsOnOwner(this.#runtime, active);
  }

  #workRuns(active: ActiveCall): boolean {
    return workRuns(this.#runtime, active);
  }

  #holdLineAwake(active: ActiveCall): void {
    holdLineAwake(active, this.#runtime, this.#standbyHost());
  }

  #setBusy(active: ActiveCall, busy: boolean): void {
    if (active.botBusy === busy) return;
    active.botBusy = busy;
    const host = this.#standbyHost();
    this.#holdLineAwake(active);
    if (busy) {
      active.runStartedAt = this.#now();
      active.stepCount = 0;
      active.lastStepLabel = null;
      clearIdleTimer(active);
      startStatusTimer(active, host);
      if (!active.activity) this.#setActivity(active, "Working…");
    } else {
      clearStatusTimer(active);
      if (!this.#waitsOnOwner(active)) this.#setActivity(active, null);
      resetIdleTimer(active, host);
    }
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

  #setActivity(active: ActiveCall, activity: string | null): void {
    if (active.activity === activity) return;
    active.activity = activity;
    this.#broadcast({ type: "activity", callId: active.callId, activity });
  }

  #setPrompt(active: ActiveCall, prompt: ActiveCallPrompt | null): void {
    active.prompt = prompt;
    this.#broadcast({ type: "prompt", callId: active.callId, prompt });
    this.#holdLineAwake(active);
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
      clearRedialTimer(active);
      active.redialSeq += 1;
      active.waitManager.stop();
      clearStatusTimer(active);
      clearIdleTimer(active);
      if (active.pageGoneTimer) clearTimeout(active.pageGoneTimer);
      if (active.usageTimer) clearInterval(active.usageTimer);
      if (active.dailyLimitTimer) clearTimeout(active.dailyLimitTimer);
      active.offLine();
      active.offWait();
      active.offChatChange();
      active.stopWatchingBot();
      active.releaseLiveAccess();
      await active.chatSub?.stop().catch((error: unknown) => {
        logger.warn({ error, callId: active.callId }, "Calls: failed to stop chat watch");
      });
      await active.line.close().catch((error: unknown) => {
        logger.warn({ error, callId: active.callId }, "Calls: failed to close voice line");
      });

      const usage = callUsageSeconds(active, this.#now());
      const costUsd = callCostUsd(
        usage.activeSeconds,
        usage.standbySeconds,
        active.settings.provider,
      );
      if (voiceCallMachine.can(active.status, "ended")) {
        active.status = "ended";
      }
      markCallEnded({
        callId: active.callId,
        costUsd,
      });

      if (this.#active === active) this.#active = null;

      this.#broadcast({
        type: "ended",
        callId: active.callId,
        reason,
        message: endReasonMessage(reason),
      });

      await postCallClosingSummary({
        active,
        durationSeconds: usage.activeSeconds + usage.standbySeconds,
        endReason: reason,
        host: this.#handoffHost(),
      });
    })();
    active.ending = finish;
    return finish;
  }
}
