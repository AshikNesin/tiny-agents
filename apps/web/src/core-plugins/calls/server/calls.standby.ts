import type { CallStreamEvent, VoiceCallEndReason } from "../contract";
import { voiceCallMachine } from "../machine";
import {
  buildStatusNoteText,
  callUsageSeconds,
  queuePendingSpeech,
  setPhaseMode,
  type ActiveCall,
  type CallTimings,
} from "./calls.active";
import { cancelWakeRedialOnAwake, startServerRedial, type RedialHost } from "./calls.redial";
import { callCostUsd, dailyLimitReached } from "./calls.settings";
import { transitionCallRecord } from "./calls.store";
import { scrubAndClamp } from "./calls.text";

export interface StandbyHost extends RedialHost {
  readonly timings: CallTimings;
  waitsOnOwner(active: ActiveCall): boolean;
  workRuns(active: ActiveCall): boolean;
  broadcast(event: CallStreamEvent): void;
  endCall(active: ActiveCall, reason: VoiceCallEndReason): Promise<void>;
}

export function sayOnLine(
  active: ActiveCall,
  text: string,
  about: string | undefined,
  host: StandbyHost,
): void {
  const clean = scrubAndClamp(text);
  if (!clean || active.ending) return;
  if (active.status === "asleep") {
    queuePendingSpeech(active, [{ text: clean, ...(about ? { about } : {}) }]);
    startServerRedial(active, "wake", host);
    return;
  }
  if (active.status === "redialing") {
    queuePendingSpeech(active, [{ text: clean, ...(about ? { about } : {}) }]);
    return;
  }
  active.line.say(clean, about);
}

export function noteOnLine(active: ActiveCall, text: string, about?: string): void {
  const clean = scrubAndClamp(text);
  if (!clean || active.ending || active.status !== "live") return;
  active.line.note(clean, about);
}

export function handleAsleepEvent(active: ActiveCall, host: StandbyHost): void {
  if (active.status !== "live" || !voiceCallMachine.can("live", "asleep")) return;
  if (!transitionCallRecord(active.callId, "asleep")) return;
  active.status = "asleep";
  setPhaseMode(active, "standby", host.now());
  host.broadcast({ type: "status", callId: active.callId, status: "asleep" });
}

export function handleAwakeEvent(active: ActiveCall, host: StandbyHost): void {
  if (cancelWakeRedialOnAwake(active, host)) {
    resetIdleTimer(active, host);
    return;
  }
  if (active.status === "asleep" && voiceCallMachine.can("asleep", "live")) {
    if (transitionCallRecord(active.callId, "live")) {
      active.status = "live";
      setPhaseMode(active, "active", host.now());
      host.broadcast({ type: "status", callId: active.callId, status: "live" });
      const toSpeak = active.pendingToSpeak.splice(0);
      for (const item of toSpeak) {
        active.line.say(item.text, item.about);
      }
    }
  }
  resetIdleTimer(active, host);
}

export function clearStatusTimer(active: ActiveCall): void {
  if (active.statusTimer) {
    clearInterval(active.statusTimer);
    active.statusTimer = undefined;
  }
}

export function startStatusTimer(active: ActiveCall, host: StandbyHost): void {
  clearStatusTimer(active);
  active.statusTimer = setInterval(() => {
    if (active.ending || !host.isCurrent(active) || !active.botBusy) return;
    if (host.waitsOnOwner(active)) {
      noteOnLine(active, "Not working right now: waiting for the owner's answer on screen.");
      return;
    }
    noteOnLine(active, buildStatusNoteText(active, host.now()), active.activeDelegationId);
  }, host.timings.statusNoteMs);
  active.statusTimer.unref?.();
}

export function clearIdleTimer(active: ActiveCall): void {
  if (active.idleTimer) {
    clearTimeout(active.idleTimer);
    active.idleTimer = undefined;
  }
}

export function resetIdleTimer(active: ActiveCall, host: StandbyHost): void {
  clearIdleTimer(active);
  if (active.ending || host.workRuns(active)) return;
  active.idleTimer = setTimeout(() => {
    active.idleTimer = undefined;
    if (active.ending || !host.isCurrent(active)) return;
    if (host.workRuns(active)) return;
    void host.endCall(active, "idle");
  }, host.timings.idleMs);
  active.idleTimer.unref?.();
}

export function checkDailyLimit(active: ActiveCall, host: StandbyHost): void {
  if (active.ending || !host.isCurrent(active)) return;
  const usage = callUsageSeconds(active, host.now());
  const total =
    active.spentBeforeCallUsd +
    callCostUsd(usage.activeSeconds, usage.standbySeconds, active.settings.provider);
  if (active.dailyWarningSent) return;
  if (!dailyLimitReached(active.settings.provider, total, active.dailyLimitUsd)) return;
  active.dailyWarningSent = true;
  const warning = `Daily voice call limit ($${active.dailyLimitUsd.toFixed(2)}) reached. Ending the call shortly.`;
  active.warning = warning;
  host.broadcast({ type: "warning", callId: active.callId, message: warning });
  sayOnLine(
    active,
    "We've reached your daily voice call spending limit, so I'm going to hang up in a moment.",
    undefined,
    host,
  );
  active.dailyLimitTimer = setTimeout(() => {
    active.dailyLimitTimer = undefined;
    if (host.isCurrent(active)) void host.endCall(active, "daily_limit");
  }, host.timings.dailyWarningLeadMs);
  active.dailyLimitTimer.unref?.();
}
