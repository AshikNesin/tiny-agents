import { Boom, HttpError } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import type { AgentRuntime } from "@tiny-agents/agent";
import { conversationRef } from "../../../server/api/bots/bots.conversation";
import { getBotMemorySnapshot } from "../../memory/server/public";
import type {
  CallStreamEvent,
  RedialCallResult,
  VoiceCallEndReason,
  VoiceCallErrorCode,
  VoiceCallProvider,
} from "../contract";
import { voiceCallMachine } from "../machine";
import {
  callUsageSeconds,
  queuePendingSpeech,
  readTokenVersion,
  setPhaseMode,
  type ActiveCall,
  type CallTimings,
  type RedialReason,
} from "./calls.active";
import { callCostUsd, callsEnabled, dailyLimitReached } from "./calls.settings";
import { transitionCallRecord } from "./calls.store";
import { buildHistorySeed, buildRedialDirective, buildSessionInstructions } from "./calls.text";
import { VoiceLineError, type LineEvent, type OpenLine, type VoiceLine } from "./voice-line";

const LINE_ERROR_CODES: Readonly<Record<VoiceCallProvider, VoiceCallErrorCode>> = {
  openai: "OPENAI_ERROR",
  deepgram: "DEEPGRAM_ERROR",
  "pi-speech": "PI_SPEECH_ERROR",
};

export interface RedialHost {
  voiceLineFor(provider: VoiceCallProvider): VoiceLine;
  issueMediaTicket?(active: ActiveCall): string;
  readonly runtime: AgentRuntime;
  readonly timings: CallTimings;
  now(): number;
  isCurrent(active: ActiveCall): boolean;
  broadcast(event: CallStreamEvent): void;
  attachLine(active: ActiveCall, line: OpenLine): void;
  endCall(active: ActiveCall, reason: VoiceCallEndReason): Promise<void>;
}

export function toHttpError(error: unknown): unknown {
  if (!(error instanceof VoiceLineError)) return error;
  return new HttpError(error.status, error.message, undefined, error.code);
}

function closeLineQuietly(line: OpenLine, callId: string, context: string): Promise<void> {
  return line.close().catch((error: unknown) => {
    logger.debug({ error, callId }, `Calls: failed to close line (${context})`);
  });
}

export function clearRedialTimer(active: ActiveCall): void {
  if (active.redialTimeoutTimer) {
    clearTimeout(active.redialTimeoutTimer);
    active.redialTimeoutTimer = undefined;
  }
}

export function redialReasonForClose(event: Extract<LineEvent, { type: "closed" }>): RedialReason {
  const reason = (event.reason ?? "").toLowerCase();
  if (
    reason.includes("limit") ||
    reason.includes("duration") ||
    reason.includes("timeout") ||
    reason.includes("length")
  ) {
    return "limit";
  }
  return "dropped";
}

export function startServerRedial(
  active: ActiveCall,
  reason: RedialReason,
  host: RedialHost,
): boolean {
  if (active.ending || !host.isCurrent(active)) return false;
  if (active.status === "redialing") {
    if (active.redialReason === "wake" && reason !== "wake") {
      active.redialReason = reason;
    }
    return true;
  }
  if (!voiceCallMachine.can(active.status, "redialing")) return false;
  if (!transitionCallRecord(active.callId, "redialing")) return false;
  active.status = "redialing";
  active.redialReason = reason;
  active.redialStartedAt = host.now();
  active.redialAttempts = 0;
  clearRedialTimer(active);
  active.redialTimeoutTimer = setTimeout(() => {
    active.redialTimeoutTimer = undefined;
    if (active.ending || !host.isCurrent(active) || active.status !== "redialing") return;
    void host.endCall(active, "redial_failed");
  }, host.timings.redialWindowMs);
  active.redialTimeoutTimer.unref?.();
  host.broadcast({ type: "status", callId: active.callId, status: "redialing" });
  host.broadcast({ type: "redial", callId: active.callId, attempt: 1, reason });
  return true;
}

export function cancelWakeRedialOnAwake(active: ActiveCall, host: RedialHost): boolean {
  if (active.status !== "redialing" || active.redialReason !== "wake") return false;
  if (!voiceCallMachine.can("redialing", "live")) return false;
  if (!transitionCallRecord(active.callId, "live", { providerSessionId: active.line.sessionId })) {
    return false;
  }
  active.redialSeq += 1;
  clearRedialTimer(active);
  active.redialReason = null;
  active.redialStartedAt = null;
  active.redialAttempts = 0;
  active.status = "live";
  setPhaseMode(active, "active", host.now());
  host.broadcast({ type: "status", callId: active.callId, status: "live" });
  const toSpeak = active.pendingToSpeak.splice(0);
  for (const item of toSpeak) {
    active.line.say(item.text, item.about);
  }
  return true;
}

export async function performRedial(
  active: ActiveCall | null,
  input: { callId: string; offer?: string; userId: number; reason?: "wake" },
  host: RedialHost,
): Promise<RedialCallResult> {
  if (!callsEnabled()) {
    throw Boom.conflict("Turn on Voice calls in Settings → Features.", undefined, "FEATURE_OFF");
  }
  if (!active || active.ending || active.callId !== input.callId) {
    throw Boom.notFound("No active call with that id.");
  }
  if (active.userId !== input.userId) {
    throw Boom.forbidden("Only the owner who started this call can redial it.");
  }
  if (active.tokenVersion !== null && readTokenVersion(active.userId) !== active.tokenVersion) {
    await host.endCall(active, "signed_out");
    throw Boom.unauthorized("Your session ended. Sign in again.");
  }
  const now = host.now();
  const usage = callUsageSeconds(active, now);
  const spent =
    active.spentBeforeCallUsd +
    callCostUsd(usage.activeSeconds, usage.standbySeconds, active.settings.provider);
  if (dailyLimitReached(active.settings.provider, spent, active.dailyLimitUsd)) {
    await host.endCall(active, "daily_limit");
    throw Boom.conflict("Daily voice call limit reached.", undefined, "DAILY_LIMIT");
  }

  const waking = input.reason === "wake" && active.status === "asleep";
  if (active.status !== "redialing") {
    if (!voiceCallMachine.can(active.status, "redialing")) {
      throw Boom.conflict("This call cannot be redialed right now.");
    }
    if (!transitionCallRecord(active.callId, "redialing")) {
      throw Boom.conflict("This call cannot be redialed right now.");
    }
    active.status = "redialing";
    active.redialReason = waking ? "wake" : (active.redialReason ?? "dropped");
    active.redialStartedAt = now;
    active.redialAttempts = 0;
    clearRedialTimer(active);
    active.redialTimeoutTimer = setTimeout(() => {
      active.redialTimeoutTimer = undefined;
      if (active.ending || !host.isCurrent(active) || active.status !== "redialing") return;
      void host.endCall(active, "redial_failed");
    }, host.timings.redialWindowMs);
    active.redialTimeoutTimer.unref?.();
    host.broadcast({ type: "status", callId: active.callId, status: "redialing" });
    if (waking)
      host.broadcast({ type: "redial", callId: active.callId, attempt: 1, reason: "wake" });
  }

  const startedAt = active.redialStartedAt ?? now;
  const elapsed = now - startedAt;
  if (
    active.redialAttempts >= host.timings.maxRedialAttempts ||
    elapsed >= host.timings.redialWindowMs
  ) {
    await host.endCall(active, "redial_failed");
    throw Boom.conflict(
      "Could not reconnect the voice line.",
      undefined,
      LINE_ERROR_CODES[active.settings.provider],
    );
  }

  active.redialAttempts += 1;
  const mySeq = ++active.redialSeq;
  const isWake = active.redialReason === "wake";
  const oldLine = active.line;
  queuePendingSpeech(active, oldLine.undelivered());

  if (!isWake) {
    active.offLine();
    active.offLine = () => {};
    await closeLineQuietly(oldLine, active.callId, "closing old session before redial");
    if (active.ending || !host.isCurrent(active) || active.redialSeq !== mySeq) {
      throw Boom.conflict("Redial cancelled.");
    }
  }

  const chat = await host.runtime.readChat(conversationRef(active.conversationId));
  if (active.ending || !host.isCurrent(active) || active.redialSeq !== mySeq) {
    throw Boom.conflict("Redial cancelled.");
  }

  const memory = active.botMemoryEnabled
    ? getBotMemorySnapshot(active.botId, active.conversationId)
    : null;
  const persona = buildSessionInstructions({
    botName: active.botName,
    botDescription: active.botDescription,
    botSystemPrompt: active.botSystemPrompt,
    timeZone: active.tz,
    now: host.now(),
    memory,
    isRedial: true,
  });
  const history = buildHistorySeed(chat.messages, active.transcript);
  const speakFirstCount = active.pendingToSpeak.length;
  const openingDirective = buildRedialDirective(active.pendingToSpeak.slice(0, speakFirstCount));

  let newLine: OpenLine;
  try {
    newLine = await host.voiceLineFor(active.settings.provider).open({
      ...(input.offer ? { offer: input.offer } : {}),
      persona,
      history,
      ...(openingDirective ? { openingDirective } : {}),
      openingSpeech: active.pendingToSpeak.slice(0, speakFirstCount),
      voice: active.settings.voice,
      speechEagerness: active.settings.speechEagerness,
      thinkModel: active.settings.thinkModel,
      speechSpeed: active.settings.speechSpeed,
      apiKey: active.apiKey,
      ...(active.serverUrl ? { serverUrl: active.serverUrl } : {}),
    });
  } catch (error) {
    const afterNow = host.now();
    const expired =
      active.redialAttempts >= host.timings.maxRedialAttempts ||
      afterNow - startedAt >= host.timings.redialWindowMs;
    if (expired && !active.ending && host.isCurrent(active) && active.redialSeq === mySeq) {
      await host.endCall(active, "redial_failed");
    }
    throw toHttpError(error);
  }

  const superseded =
    active.ending !== null ||
    !host.isCurrent(active) ||
    active.redialSeq !== mySeq ||
    active.status !== "redialing";
  if (superseded) {
    await closeLineQuietly(newLine, active.callId, "closing superseded redial session");
    throw Boom.conflict("Redial superseded.");
  }

  if (!transitionCallRecord(active.callId, "live", { providerSessionId: newLine.sessionId })) {
    await closeLineQuietly(newLine, active.callId, "closing line after rejected live transition");
    throw Boom.conflict("Call could not return to live state.");
  }

  active.offLine();
  active.offLine = () => {};
  if (oldLine !== newLine) {
    void closeLineQuietly(oldLine, active.callId, "closing replaced session after redial");
  }

  active.priorSessionBilledSeconds += active.currentSessionReportedSeconds;
  active.currentSessionReportedSeconds = 0;
  active.line = newLine;
  active.waitManager.resetSessionTiming();
  active.status = "live";
  active.redialReason = null;
  active.redialStartedAt = null;
  active.redialAttempts = 0;
  clearRedialTimer(active);
  setPhaseMode(active, "active", host.now());
  host.attachLine(active, newLine);

  const arrivedDuringRedial = active.pendingToSpeak.slice(speakFirstCount);
  active.pendingToSpeak = [];
  for (const item of arrivedDuringRedial) {
    newLine.say(item.text, item.about);
  }

  host.broadcast({ type: "status", callId: active.callId, status: "live" });
  return lineResult(active, newLine, host);
}

export function lineResult(
  active: ActiveCall,
  line: OpenLine,
  host: Pick<RedialHost, "issueMediaTicket">,
): RedialCallResult {
  return {
    callId: active.callId,
    answer: line.answer,
    transport: line.transport,
    ticket:
      line.transport === "ws" && line.media && host.issueMediaTicket
        ? host.issueMediaTicket(active)
        : null,
  };
}
