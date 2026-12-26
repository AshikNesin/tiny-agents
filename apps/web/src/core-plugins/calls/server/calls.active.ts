import { eq } from "drizzle-orm";
import type { ChatSubscription } from "@tiny-agents/agent";
import { bots, db, users } from "../../../server/db";
import type { CallCaptionLine } from "../contract";
import type { VoiceCallStatus } from "../machine";
import type { ChatWatchState } from "./calls.observer";
import { formatCallDuration } from "./calls.text";
import type { OpenLine } from "./voice-line";

export interface CallTimings {
  handoffWaitMs: number;
  progressThrottleMs: number;
  statusNoteMs: number;
  idleMs: number;
  pageGoneMs: number;
  dailyWarningLeadMs: number;
  usageCheckMs: number;
}

export const DEFAULT_TIMINGS: CallTimings = {
  handoffWaitMs: 700,
  progressThrottleMs: 4_000,
  statusNoteMs: 30_000,
  idleMs: 5 * 60_000,
  pageGoneMs: 30_000,
  dailyWarningLeadMs: 5_000,
  usageCheckMs: 15_000,
};

export const MAX_SEEN_EVENTS = 2_000;
export const MAX_CAPTIONS_IN_SNAPSHOT = 80;

export interface ActiveCall extends ChatWatchState {
  botId: string;
  botName: string;
  userId: number;
  tokenVersion: number | null;
  status: VoiceCallStatus;
  startedAt: number;
  line: OpenLine;
  transcript: CallCaptionLine[];
  captionSeq: number;
  handedOffIndex: number;
  lastHandoffLines: CallCaptionLine[];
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

export function appendCallCaption(
  active: ActiveCall,
  speaker: "owner" | "assistant",
  delta: string,
  now: number,
): CallCaptionLine | null {
  if (!delta) return null;
  const last = active.transcript.at(-1);
  const canExtend =
    last !== undefined &&
    last.speaker === speaker &&
    (speaker === "assistant" || active.transcript.length - 1 >= active.handedOffIndex);
  if (canExtend) {
    last.text += delta;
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
