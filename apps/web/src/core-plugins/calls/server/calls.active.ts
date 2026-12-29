import { logger } from "@groot/core/logger";
import { eq } from "drizzle-orm";
import type { ChatSubscription } from "@tiny-agents/agent";
import { bots, db, users } from "../../../server/db";
import {
  VOICE_PROVIDERS,
  type ActiveCallPrompt,
  type ActiveCallSnapshot,
  type ActiveCallSummary,
  type CallCaptionLine,
  type CallStreamEvent,
  type VoiceCallProvider,
  type VoiceCallSettings,
} from "../contract";
import type { VoiceCallStatus } from "../machine";
import type { VoiceWaitManager } from "./calls.approvals";
import type { AdmittedCall } from "./calls.admission";
import type { VoiceProvider } from "./voice-provider";
import { freshChatWatch, type ChatWatchState } from "./calls.observer";
import { formatCallDuration } from "./calls.text";
import type { LineMedia, OpenLine, PendingSpeech } from "./voice-line";

export interface CallTimings {
  handoffWaitMs: number;
  progressThrottleMs: number;
  statusNoteMs: number;
  idleMs: number;
  pageGoneMs: number;
  dailyWarningLeadMs: number;
  usageCheckMs: number;
  redialWindowMs: number;
  maxRedialAttempts: number;
  approvalQuietMs: number;
  classifyTimeoutMs: number;
  closingCheckTimeoutMs: number;
}

export const DEFAULT_TIMINGS: CallTimings = {
  handoffWaitMs: 700,
  progressThrottleMs: 4_000,
  statusNoteMs: 30_000,
  idleMs: 5 * 60_000,
  pageGoneMs: 30_000,
  dailyWarningLeadMs: 5_000,
  usageCheckMs: 15_000,
  redialWindowMs: 60_000,
  maxRedialAttempts: 5,
  approvalQuietMs: 1_200,
  classifyTimeoutMs: 1_500,
  closingCheckTimeoutMs: 10_000,
};

export const MAX_SEEN_EVENTS = 2_000;
const MAX_CAPTIONS_IN_SNAPSHOT = 80;
const SILENT_LINE_ERROR_CODES: ReadonlySet<string> = new Set([
  "context_injection_incomplete",
  "FUNCTION_CALL_CANCELLED",
]);

export function reportLineError(
  active: ActiveCall,
  event: { code?: string; message: string },
  broadcast: (event: CallStreamEvent) => void,
): void {
  logger.warn(
    {
      callId: active.callId,
      ...(event.code ? { code: event.code } : {}),
      error: { name: "VoiceLineError", message: event.message },
    },
    "Voice line reported an error; the call goes on",
  );
  if (!event.code || !SILENT_LINE_ERROR_CODES.has(event.code)) {
    active.warning = event.message;
    broadcast({ type: "warning", callId: active.callId, message: event.message });
  }
}

export type RedialReason = "dropped" | "wake" | "limit";

export interface ActiveCall extends ChatWatchState {
  botId: string;
  botName: string;
  botDescription: string;
  botSystemPrompt: string;
  botModelId: string | null;
  botMemoryEnabled: boolean;
  tz: string;
  provider: VoiceProvider;
  apiKey: string;
  settings: VoiceCallSettings;
  userId: number;
  tokenVersion: number | null;
  status: VoiceCallStatus;
  startedAt: number;
  line: OpenLine;
  transcript: CallCaptionLine[];
  captionSeq: number;
  handedOffIndex: number;
  handledLineIds: Set<string>;
  voiceDecisions: string[];
  lastHandoffLines: CallCaptionLine[];
  handoffSeq: number;
  activeDelegationId: string | undefined;
  pendingDelegationId: string | undefined;
  seenEvents: Set<string>;
  activity: string | null;
  prompt: ActiveCallPrompt | null;
  warning: string | null;
  botBusy: boolean;
  cancelRequested: boolean;
  runStartedAt: number;
  waitManager: VoiceWaitManager;
  phaseMode: "active" | "standby";
  phaseSince: number;
  activeMs: number;
  standbyMs: number;
  priorSessionBilledSeconds: number;
  currentSessionReportedSeconds: number;
  spentBeforeCallUsd: number;
  dailyLimitUsd: number;
  dailyWarningSent: boolean;
  pendingToSpeak: PendingSpeech[];
  redialSeq: number;
  redialAttempts: number;
  redialStartedAt: number | null;
  redialReason: RedialReason | null;
  redialTimeoutTimer: ReturnType<typeof setTimeout> | undefined;
  chatSub: ChatSubscription | undefined;
  offLine: () => void;
  offWait: () => void;
  offChatChange: () => void;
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

export function createActiveCall(
  input: AdmittedCall & {
    callId: string;
    userId: number;
    tz: string;
    startedAt: number;
    line: OpenLine;
    busy: boolean;
  },
): ActiveCall {
  return {
    callId: input.callId,
    botId: input.bot.id,
    botName: input.bot.name,
    botDescription: input.bot.description,
    botSystemPrompt: input.bot.systemPrompt,
    botModelId: input.bot.modelId,
    botMemoryEnabled: input.bot.memoryEnabled,
    tz: input.tz,
    provider: input.provider,
    apiKey: input.apiKey,
    settings: input.settings,
    conversationId: input.bot.conversationId,
    userId: input.userId,
    tokenVersion: readTokenVersion(input.userId),
    status: "live",
    startedAt: input.startedAt,
    line: input.line,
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
    botBusy: input.busy,
    cancelRequested: false,
    runStartedAt: input.startedAt,
    waitManager: null as unknown as VoiceWaitManager,
    phaseMode: "active",
    phaseSince: input.startedAt,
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
}

export function readTokenVersion(userId: number): number | null {
  const row = db
    .select({ tokenVersion: users.tokenVersion })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return row ? row.tokenVersion : null;
}

export function botExists(botId: string): boolean {
  return db.select({ id: bots.id }).from(bots).where(eq(bots.id, botId)).get() !== undefined;
}

function flushPhaseTime(active: ActiveCall, now: number): void {
  const delta = Math.max(0, now - active.phaseSince);
  if (active.phaseMode === "standby") active.standbyMs += delta;
  else active.activeMs += delta;
  active.phaseSince = now;
}

export function setPhaseMode(active: ActiveCall, mode: "active" | "standby", now: number): void {
  flushPhaseTime(active, now);
  active.phaseMode = mode;
}

export function callUsageSeconds(
  active: ActiveCall,
  now: number,
): { activeSeconds: number; standbySeconds: number } {
  const delta = Math.max(0, now - active.phaseSince);
  const standbyMs = active.standbyMs + (active.phaseMode === "standby" ? delta : 0);
  const activeMs = active.activeMs + (active.phaseMode === "active" ? delta : 0);
  const standbySeconds = Math.floor(standbyMs / 1000);
  let activeSeconds = Math.max(0, Math.ceil(activeMs / 1000));
  const totalReported = active.priorSessionBilledSeconds + active.currentSessionReportedSeconds;
  if (totalReported > activeSeconds + standbySeconds) {
    activeSeconds = totalReported - standbySeconds;
  }
  return { activeSeconds, standbySeconds };
}

export function queuePendingSpeech(active: ActiveCall, items: readonly PendingSpeech[]): void {
  for (const item of items) {
    const clean = item.text.trim();
    if (!clean) continue;
    const exists = active.pendingToSpeak.some(
      (existing) => existing.text === clean && existing.about === item.about,
    );
    if (!exists) {
      active.pendingToSpeak.push({ text: clean, ...(item.about ? { about: item.about } : {}) });
    }
  }
}

export function appendCallCaption(
  active: ActiveCall,
  speaker: "owner" | "assistant",
  delta: string,
  now: number,
  separate = false,
): CallCaptionLine | null {
  if (!delta) return null;
  const last = active.transcript.at(-1);
  const canExtend =
    last !== undefined &&
    last.speaker === speaker &&
    (speaker === "assistant" || active.transcript.length - 1 >= active.handedOffIndex);
  if (canExtend) {
    const sep =
      separate && last.text.length > 0 && !/\s$/.test(last.text) && !/^\s/.test(delta) ? " " : "";
    last.text += `${sep}${delta}`;
    return { ...last };
  }
  const line: CallCaptionLine = {
    id: `c${++active.captionSeq}`,
    speaker,
    text: delta,
    at: now,
  };
  active.transcript.push(line);
  return { ...line };
}

export function recentLinesForModel(active: ActiveCall): CallCaptionLine[] {
  const trailing = active.transcript.slice(active.handedOffIndex);
  const seen = new Set<string>();
  const recent: CallCaptionLine[] = [];
  for (const line of [...active.lastHandoffLines, ...trailing]) {
    if (seen.has(line.id)) continue;
    seen.add(line.id);
    recent.push(line);
  }
  return recent;
}

export function callSummary(active: ActiveCall | null): ActiveCallSummary | null {
  if (!active) return null;
  return {
    callId: active.callId,
    botId: active.botId,
    botName: active.botName,
    transport: VOICE_PROVIDERS[active.provider.name].transport,
  };
}

export function callSnapshot(active: ActiveCall | null): ActiveCallSnapshot | null {
  if (!active) return null;
  return {
    callId: active.callId,
    botId: active.botId,
    botName: active.botName,
    status: active.status,
    startedAt: active.startedAt,
    activity: active.activity,
    prompt: active.prompt,
    captions: active.transcript.slice(-MAX_CAPTIONS_IN_SNAPSHOT),
    warning: active.warning,
  };
}

export function buildStatusNoteText(active: ActiveCall, now: number): string {
  const elapsedSec = Math.max(1, Math.round((now - active.runStartedAt) / 1000));
  const elapsed = formatCallDuration(elapsedSec);
  const steps =
    active.stepCount > 0
      ? `, ${active.stepCount} ${active.stepCount === 1 ? "step" : "steps"}`
      : "";
  const last = active.lastStepLabel ? `, last step: ${active.lastStepLabel}` : "";
  return `Still working (${elapsed} elapsed${steps}${last}).`;
}

export function relayMediaFor(
  active: ActiveCall | null,
  userId: number,
  callId: string,
): { provider: VoiceCallProvider; media: LineMedia } | null {
  if (!active || active.ending || active.callId !== callId || active.userId !== userId) {
    return null;
  }
  if (!active.line.media) return null;
  return { provider: active.provider.name, media: active.line.media };
}
