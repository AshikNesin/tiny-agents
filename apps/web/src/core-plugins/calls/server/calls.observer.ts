import {
  isSkipReply,
  type AgentRuntime,
  type ChatEvent,
  type ChatMessage,
  type WaitEvent,
} from "@tiny-agents/agent";
import { gatedCall } from "@tiny-agents/agent/wire";
import { fallbackToolLabel, formatSpokenAnswer, splitFirstParagraph } from "./calls.text";

interface ReplyTrack {
  spokeFirst: boolean;
  spokeDetailsTail: boolean;
  notedPreamble: boolean;
  announcedEnd: boolean;
}

export interface ChatWatchState {
  readonly callId: string;
  conversationId: string;
  readonly activeDelegationId: string | undefined;
  stepCount: number;
  lastStepLabel: string | null;
  lastProgressNoteAt: number;
  baselineMessageIds: Set<string>;
  baselineLoaded: boolean;
  messages: Map<string, ChatMessage>;
  seenToolCalls: Set<string>;
  announcedUnanswered: Set<string>;
  replies: Map<string, ReplyTrack>;
  pendingLiveTransfer: ReplyTrack | null;
}

type ChatWatchProgress = Omit<ChatWatchState, "callId" | "conversationId" | "activeDelegationId">;

export function freshChatWatch(): ChatWatchProgress {
  return {
    stepCount: 0,
    lastStepLabel: null,
    lastProgressNoteAt: 0,
    baselineMessageIds: new Set(),
    baselineLoaded: false,
    messages: new Map(),
    seenToolCalls: new Set(),
    announcedUnanswered: new Set(),
    replies: new Map(),
    pendingLiveTransfer: null,
  };
}

export interface ChatWatchSink {
  say(text: string, about?: string): void;
  note(text: string, about?: string): void;
  setActivity(activity: string | null): void;
  setBusy(busy: boolean): void;
  onWaitCleared(): void;
  onWaitAdded(): void;
  now(): number;
  readonly progressThrottleMs: number;
}

interface ToolLabels {
  done: Record<string, string>;
  ask: Record<string, string>;
}

function readToolLabels(runtime: AgentRuntime): ToolLabels {
  const done: Record<string, string> = {};
  const ask: Record<string, string> = {};
  for (const capability of runtime.listCapabilities()) {
    for (const tool of capability.tools) {
      done[tool.name] = tool.label;
      if (tool.askLabel) ask[tool.name] = tool.askLabel;
    }
  }
  return { done, ask };
}

export function applyChatEvents(
  state: ChatWatchState,
  events: readonly ChatEvent[],
  runtime: AgentRuntime,
  sink: ChatWatchSink,
): void {
  const labels = readToolLabels(runtime);
  for (const event of events) {
    if (event.type === "snapshot") {
      state.messages.clear();
      for (const message of event.state.messages) state.messages.set(message.id, message);
      if (!state.baselineLoaded) {
        state.baselineLoaded = true;
        for (const message of event.state.messages) {
          state.baselineMessageIds.add(message.id);
          for (const call of message.toolCalls ?? []) state.seenToolCalls.add(call.id);
        }
        sink.setBusy(event.state.busy);
        continue;
      }
      sink.setBusy(event.state.busy);
      for (const message of event.state.messages) {
        inspectMessage(state, message, labels, sink);
      }
    } else if (event.type === "remove") {
      if (event.id === "live") {
        state.pendingLiveTransfer = state.replies.get("live") ?? null;
        state.replies.delete("live");
      }
      state.messages.delete(event.id);
    } else if (event.type === "upsert") {
      if (
        event.message.role === "assistant" &&
        !event.message.posted &&
        event.message.id !== "live" &&
        !state.baselineMessageIds.has(event.message.id) &&
        !state.replies.has(event.message.id) &&
        state.pendingLiveTransfer
      ) {
        state.replies.set(event.message.id, state.pendingLiveTransfer);
        state.pendingLiveTransfer = null;
      }
      state.messages.set(event.message.id, event.message);
      inspectMessage(state, event.message, labels, sink);
    } else if (event.type === "delta") {
      const current = state.messages.get(event.id);
      if (!current) continue;
      const updated: ChatMessage = {
        ...current,
        text: current.text + (event.text ?? ""),
        ...(event.reasoning ? { reasoning: (current.reasoning ?? "") + event.reasoning } : {}),
      };
      state.messages.set(event.id, updated);
      inspectMessage(state, updated, labels, sink);
    } else if (event.type === "busy") {
      sink.setBusy(event.busy);
    }
  }
}

function inspectMessage(
  state: ChatWatchState,
  message: ChatMessage,
  labels: ToolLabels,
  sink: ChatWatchSink,
): void {
  if (state.baselineMessageIds.has(message.id)) return;
  if (message.role === "marker" || message.quiet) return;
  if (message.role === "user") {
    if (message.status === "unanswered" && !state.announcedUnanswered.has(message.id)) {
      state.announcedUnanswered.add(message.id);
      sink.say(
        `I couldn't answer that: ${message.error ?? "the run stopped before replying"}.`,
        state.activeDelegationId,
      );
    }
    return;
  }
  if (message.requestId === `call:${state.callId}:summary`) return;
  if (isSkipReply(message)) return;

  let track = state.replies.get(message.id);
  if (!track) {
    track = {
      spokeFirst: false,
      spokeDetailsTail: false,
      notedPreamble: false,
      announcedEnd: false,
    };
    state.replies.set(message.id, track);
  }

  if (message.posted) {
    if (!track.spokeFirst && message.text.trim()) {
      track.spokeFirst = true;
      const split = splitFirstParagraph(message.text);
      sink.say(formatSpokenAnswer(split.spoken, split.hasMore));
    }
    return;
  }

  const calls = message.toolCalls ?? [];
  for (const call of calls) {
    if (state.seenToolCalls.has(call.id)) continue;
    state.seenToolCalls.add(call.id);
    const realName = gatedCall(call).name;
    const label = labels.done[realName] ?? fallbackToolLabel(realName);
    state.stepCount += 1;
    state.lastStepLabel = label;
    sink.setActivity(label);
    const now = sink.now();
    if (now - state.lastProgressNoteAt >= sink.progressThrottleMs) {
      state.lastProgressNoteAt = now;
      sink.note(`Working: ${label}.`, state.activeDelegationId);
    }
  }

  if (message.status === "error") {
    if (!track.announcedEnd) {
      track.announcedEnd = true;
      sink.say(
        `That failed: ${message.error ?? "the model returned an error"}.`,
        state.activeDelegationId,
      );
    }
    return;
  }
  if (message.status === "stopped") {
    if (!track.announcedEnd) {
      track.announcedEnd = true;
      sink.say("I stopped before finishing.", state.activeDelegationId);
    }
    return;
  }

  if (calls.length > 0) {
    if (
      message.status === "done" &&
      message.text.trim() &&
      !track.notedPreamble &&
      !track.spokeFirst
    ) {
      track.notedPreamble = true;
      sink.note(`Working note: ${message.text.trim()}`, state.activeDelegationId);
    }
    return;
  }

  const split = splitFirstParagraph(message.text);
  if (!track.spokeFirst && split.spoken && (split.complete || message.status === "done")) {
    track.spokeFirst = true;
    if (split.hasMore) track.spokeDetailsTail = true;
    sink.say(formatSpokenAnswer(split.spoken, split.hasMore), state.activeDelegationId);
    return;
  }
  if (track.spokeFirst && !track.spokeDetailsTail && message.status === "done" && split.hasMore) {
    track.spokeDetailsTail = true;
    sink.say("The details are in the chat.", state.activeDelegationId);
  }
}

export function applyWaitEvent(
  state: ChatWatchState,
  event: WaitEvent,
  runtime: AgentRuntime,
  sink: ChatWatchSink,
): void {
  if (Number(event.conversation) !== Number(state.conversationId)) return;
  if (event.change === "added") {
    sink.onWaitAdded();
    if (event.kind === "approval") {
      const labels = readToolLabels(runtime);
      const toolName = event.tool ?? "do that";
      const askLabel =
        labels.ask[toolName] ?? `use ${labels.done[toolName] ?? fallbackToolLabel(toolName)}`;
      sink.setActivity("Waiting for approval on screen");
      sink.say(
        `I need your approval to ${askLabel}. Please answer on screen.`,
        state.activeDelegationId,
      );
    } else {
      sink.setActivity("Has a question on screen");
      sink.say("I have a question for you. Please answer it on screen.", state.activeDelegationId);
    }
    return;
  }
  sink.onWaitCleared();
}
