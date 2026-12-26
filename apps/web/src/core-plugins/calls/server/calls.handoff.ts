import { logger } from "@groot/core/logger";
import type { AgentRuntime } from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import { openBotChat } from "../../../server/api/bots/bots.chat";
import { conversationRef, submitToBot } from "../../../server/api/bots/bots.conversation";
import { touchBot } from "../../../server/api/bots/bots.service";
import type { SideCaller } from "../../../server/api/bots/side-call";
import type { VoiceCallEndReason } from "../contract";
import { buildStatusNoteText, type ActiveCall, type CallTimings } from "./calls.active";
import { classifyBusyHandoff, detectMissedWorkRequest } from "./calls.classifier";
import { formatCallSummaryPost } from "./calls.text";

export interface HandoffHost {
  readonly runtime: AgentRuntime;
  readonly channel: Channel;
  readonly sideCaller: SideCaller;
  readonly timings: CallTimings;
  now(): number;
  isCurrent(active: ActiveCall): boolean;
  workRuns(active: ActiveCall): boolean;
  say(active: ActiveCall, text: string, about?: string): void;
  setActivity(active: ActiveCall, activity: string | null): void;
}

export async function submitOwnerWords(
  active: ActiveCall,
  ownerWords: string,
  delegationId: string | undefined,
  host: HandoffHost,
): Promise<void> {
  if (active.ending || !host.isCurrent(active)) return;
  if (delegationId) active.activeDelegationId = delegationId;
  host.setActivity(active, "Thinking…");
  const requestId = `call:${active.callId}:handoff:${++active.handoffSeq}`;
  await submitToBot(
    active.botId,
    {
      requestId,
      text: ownerWords,
      whenBusy: "steer",
    },
    host.runtime,
  );
  await touchBot(active.botId, ownerWords);
}

async function waitUntilNotBusy(
  active: ActiveCall,
  convRef: number,
  runtime: AgentRuntime,
): Promise<void> {
  if (!runtime.isBusy(convRef)) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      off();
      resolve();
    };
    const off = runtime.onActivity((change) => {
      if (change.conversation === convRef && !change.busy) done();
    });
    const timer = setTimeout(done, 5_000);
    timer.unref?.();
    if (!runtime.isBusy(convRef) || active.ending) done();
  });
}

async function cancelRunningWork(
  active: ActiveCall,
  delegationId: string,
  host: HandoffHost,
): Promise<void> {
  const convRef = conversationRef(active.conversationId);
  active.cancelRequested = true;
  const chat = await openBotChat(active.botId, host.runtime);
  if (active.ending || !host.isCurrent(active)) return;
  await chat.abort();
  await waitUntilNotBusy(active, convRef, host.runtime);
  if (active.ending || !host.isCurrent(active)) return;
  active.cancelRequested = false;
  host.say(active, "Okay, I've stopped working on that.", delegationId);
}

export async function runCallHandoff(
  active: ActiveCall,
  delegationId: string,
  host: HandoffHost,
): Promise<void> {
  if (active.ending || !host.isCurrent(active)) return;
  if (active.waitManager.hasOpenPrompt()) return;
  const recent = active.transcript
    .slice(active.handedOffIndex)
    .filter((line) => !active.handledLineIds.has(line.id));
  const ownerWords = recent
    .filter((line) => line.speaker === "owner")
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join(" ")
    .trim();
  if (!ownerWords) {
    host.say(active, "I didn't catch that. Could you repeat what you want me to do?", delegationId);
    return;
  }

  if (host.workRuns(active)) {
    const intent = await classifyBusyHandoff({
      sideCaller: host.sideCaller,
      utterance: ownerWords,
      botId: active.botId,
      ...(active.botModelId ? { botModelId: active.botModelId } : {}),
      timeoutMs: host.timings.classifyTimeoutMs,
    });
    if (active.ending || !host.isCurrent(active)) return;
    if (intent === "status") {
      active.handedOffIndex = active.transcript.length;
      host.say(active, buildStatusNoteText(active, host.now()), delegationId);
      return;
    }
    if (intent === "cancel") {
      active.handedOffIndex = active.transcript.length;
      await cancelRunningWork(active, delegationId, host);
      return;
    }
  }

  active.lastHandoffLines = recent.map((line) => ({ ...line }));
  active.handedOffIndex = active.transcript.length;
  await submitOwnerWords(active, ownerWords, delegationId, host);
}

export async function postCallClosingSummary(input: {
  active: ActiveCall;
  durationSeconds: number;
  endReason: VoiceCallEndReason;
  host: HandoffHost;
}): Promise<void> {
  const { active, durationSeconds, endReason, host } = input;
  const unhandedLines = active.transcript
    .slice(active.handedOffIndex)
    .filter((line) => !active.handledLineIds.has(line.id));
  const unhandedOwnerWords = unhandedLines
    .filter((line) => line.speaker === "owner")
    .map((line) => line.text.trim())
    .filter(Boolean);
  const notPassedToBot =
    unhandedOwnerWords.length > 0
      ? await detectMissedWorkRequest({
          sideCaller: host.sideCaller,
          ownerLines: unhandedOwnerWords,
          botId: active.botId,
          ...(active.botModelId ? { botModelId: active.botModelId } : {}),
          timeoutMs: host.timings.closingCheckTimeoutMs,
        })
      : null;
  const summary = formatCallSummaryPost({
    durationSeconds,
    transcript: active.transcript,
    unhandedLines,
    endReason,
    notPassedToBot,
    voiceDecisions: active.voiceDecisions,
  });
  await host.channel
    .post({
      botId: active.botId,
      requestId: `call:${active.callId}:summary`,
      text: summary.text,
      context: summary.context,
    })
    .catch((error: unknown) => {
      logger.warn({ error, callId: active.callId }, "Calls: failed to post call summary row");
    });
}
