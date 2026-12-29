import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";
import {
  isSkipReply,
  renderMemorySnapshot,
  secretRedactor,
  type ChatMessage,
  type MemorySnapshot,
} from "@tiny-agents/agent";
import type { CallCaptionLine, VoiceCallEndReason } from "../contract";
import { hasUnspeakableBlock, speakableText } from "./calls.speakable";
import type { PendingSpeech, SpokenLine } from "./voice-line";

dayjs.extend(utc);
dayjs.extend(timezone);

const MAX_APPEND_BYTES = 500;
const MAX_HISTORY_MESSAGES = 128;
const MAX_HISTORY_BYTES = 16_000;
const MAX_INSTRUCTIONS_CHARS = 48_000;
export const DETAILS_IN_CHAT = "The details are in the chat.";
const ELLIPSIS = "…";

function clampUtf8(text: string, maxBytes = MAX_APPEND_BYTES): string {
  const clean = text.trim();
  if (!clean) return "";
  if (Buffer.byteLength(clean, "utf8") <= maxBytes) return clean;
  const suffixBytes = Buffer.byteLength(ELLIPSIS, "utf8");
  const budget = Math.max(0, maxBytes - suffixBytes);
  let out = "";
  let used = 0;
  for (const ch of clean) {
    const size = Buffer.byteLength(ch, "utf8");
    if (used + size > budget) break;
    out += ch;
    used += size;
  }
  return out.trimEnd() + ELLIPSIS;
}

export function scrubAndClamp(text: string, maxBytes = MAX_APPEND_BYTES): string {
  return clampUtf8(secretRedactor.scrub(text), maxBytes);
}

export interface SplitParagraph {
  spoken: string;
  hasMore: boolean;
  complete: boolean;
}

export function splitFirstParagraph(text: string): SplitParagraph {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return { spoken: "", hasMore: false, complete: false };
  const match = /\n[ \t]*\n/.exec(normalized);
  if (!match) return { spoken: normalized, hasMore: false, complete: false };
  const spoken = normalized.slice(0, match.index).trim();
  const rest = normalized.slice(match.index + match[0].length).trim();
  return { spoken, hasMore: rest.length > 0, complete: true };
}

export function formatSpokenAnswer(firstParagraph: string, hasMore: boolean): string {
  const scrubbed = speakableText(secretRedactor.scrub(firstParagraph));
  const tooLong = Buffer.byteLength(scrubbed, "utf8") > MAX_APPEND_BYTES;
  const tail =
    hasMore || tooLong || hasUnspeakableBlock(firstParagraph) ? ` ${DETAILS_IN_CHAT}` : "";
  if (!scrubbed) return tail.trim();
  if (!tail) return clampUtf8(scrubbed);
  const tailBytes = Buffer.byteLength(tail, "utf8");
  const body = clampUtf8(scrubbed, Math.max(16, MAX_APPEND_BYTES - tailBytes));
  return `${body}${tail}`;
}

export function buildHistorySeed(
  messages: readonly ChatMessage[],
  callLines: readonly CallCaptionLine[] = [],
): SpokenLine[] {
  const candidates: SpokenLine[] = [];
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    if (message.quiet || isSkipReply(message)) continue;
    const raw = secretRedactor.scrub(message.text).trim();
    if (!raw) continue;
    candidates.push({ role: message.role, text: raw });
  }
  for (const line of callLines) {
    const raw = secretRedactor.scrub(line.text).trim();
    if (!raw) continue;
    candidates.push({
      role: line.speaker === "owner" ? "user" : "assistant",
      text: raw,
    });
  }
  const picked: SpokenLine[] = [];
  let bytes = 0;
  for (let i = candidates.length - 1; i >= 0 && picked.length < MAX_HISTORY_MESSAGES; i--) {
    const item = candidates[i]!;
    const clipped =
      item.text.length > 1_200 ? `${item.text.slice(0, 1_199).trimEnd()}…` : item.text;
    const size = Buffer.byteLength(clipped, "utf8");
    if (bytes + size > MAX_HISTORY_BYTES && picked.length > 0) break;
    picked.push({ role: item.role, text: clipped });
    bytes += size;
  }
  return picked.reverse();
}

export function buildRedialDirective(speakFirst: readonly PendingSpeech[]): string | undefined {
  const lines = speakFirst
    .map((entry) => scrubAndClamp(entry.text))
    .filter((text) => text.length > 0);
  if (lines.length === 0) return undefined;
  return secretRedactor.scrub(
    `The voice line just reconnected. Do not greet again. Begin speaking right away to tell the owner the following in your own natural words:\n${lines.join("\n")}`,
  );
}

export function buildSessionInstructions(input: {
  botName: string;
  botDescription: string;
  botSystemPrompt: string;
  timeZone: string;
  now: number;
  memory: MemorySnapshot | null;
  isRedial?: boolean;
  briefingLines?: readonly string[];
}): string {
  const localNow = dayjs(input.now).tz(input.timeZone);
  const today = localNow.format("dddd, MMMM D, YYYY, HH:mm");
  const memoryText = input.memory ? renderMemorySnapshot(input.memory) : null;
  const briefing =
    !input.isRedial && input.briefingLines ? input.briefingLines.filter(Boolean) : [];
  const openingRule = input.isRedial
    ? "This call just reconnected seamlessly. Do not greet the owner again; continue naturally from the conversation so far."
    : briefing.length > 0
      ? "Start the call with a brief, natural greeting, mention the most important waiting item below in one short sentence, and listen."
      : "Start the call with a plain, brief hello and ask how you can help.";
  const sections: string[] = [
    `You are ${input.botName}, speaking aloud on a live voice call with the owner.`,
    input.botDescription.trim() ? `About you: ${input.botDescription.trim()}` : undefined,
    input.botSystemPrompt.trim()
      ? `Your persona and guidance:\n${input.botSystemPrompt.trim().slice(0, 4_000)}`
      : undefined,
    `Current date and time: ${today} (${input.timeZone}).`,
    'Speak naturally as yourself using first person ("I"). Never mention a backend, a delegation system, or another model.',
    openingRule,
    briefing.length > 0
      ? `## Waiting on the owner\n${briefing.map((line) => `- ${line}`).join("\n")}`
      : undefined,
    "Keep spoken replies short, plain, and conversational. Never claim a task succeeded or invent tool results before the server tells you the result.",
    '## Backchannel policy\nListen attentively. Do not take over the floor on brief pauses or backchannels like "mm-hm", "uh-huh", or coughs.',
    "## Interruption policy\nIf the owner starts talking while you are speaking, stop mid-word, stay silent until they finish, and never talk over them. Stopping speech does not stop work already in progress.",
    '## Delegation policy\nWhenever the owner asks you to look something up, check data, run tools, change files, send messages, or do real work, delegate immediately and give a brief acknowledgment such as "Let me check." Do not promise work without delegating. While work is running, answer small talk or status questions honestly using only the notes you receive.',
    memoryText ? memoryText : undefined,
  ].filter((part): part is string => Boolean(part));
  const full = secretRedactor.scrub(sections.join("\n\n"));
  return full.length > MAX_INSTRUCTIONS_CHARS
    ? `${full.slice(0, MAX_INSTRUCTIONS_CHARS - 1).trimEnd()}…`
    : full;
}

export function buildOpeningGreeting(botName: string, briefingLines: readonly string[]): string {
  const first = briefingLines.map((line) => line.trim()).find(Boolean);
  return secretRedactor.scrub(
    first
      ? `Hi, it's ${botName}. ${first}. How can I help?`
      : `Hi, it's ${botName}. How can I help?`,
  );
}

const ANSWER_SHAPE_NOTE =
  "Begin your reply with what you would say aloud: one or two plain sentences with no markdown or lists. Then a blank line, then anything worth reading in the chat.";
const READ_ALOUD_NOTE =
  "Your first paragraph is read aloud word for word, so make it one to three short sentences a person would say on the phone, with no markdown, lists, links or code. Then a blank line, then anything worth reading in the chat. Before you use tools, say what you are about to do in one short sentence, so the owner is not left in silence.";

export function buildModelCallNote(
  recentLines: readonly CallCaptionLine[],
  readsVerbatim = false,
): string {
  const transcriptLines = recentLines
    .filter((line) => line.text.trim().length > 0)
    .slice(-16)
    .map((line) => `${line.speaker === "owner" ? "Owner" : "You"}: ${line.text.trim()}`);
  const parts = [
    "[App note — added by tiny-agents, not the owner's words]",
    "You are on a live voice call with the owner.",
    ...(transcriptLines.length > 0
      ? ["Recent call lines since the last hand-off:", ...transcriptLines]
      : []),
    "The owner's message was transcribed from live speech. Names, spellings, and numbers may be wrong; double-check before acting on them.",
    readsVerbatim ? READ_ALOUD_NOTE : ANSWER_SHAPE_NOTE,
  ];
  return secretRedactor.scrub(parts.join("\n"));
}

export function formatCallDuration(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return `${whole}s`;
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  if (mins < 60) return secs === 0 ? `${mins} min` : `${mins}m ${secs}s`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins === 0 ? `${hours}h` : `${hours}h ${remMins}m`;
}

const END_REASON_NOTES: Record<VoiceCallEndReason, string> = {
  owner_hangup: "Ended by you.",
  idle: "Ended after 5 minutes of quiet.",
  page_gone: "Ended after the browser disconnected.",
  signed_out: "Ended when you signed out.",
  daily_limit: "Ended after reaching the daily voice spending limit.",
  feature_disabled: "Ended because voice calls were turned off.",
  redial_failed: "Ended because the voice line could not reconnect.",
  line_closed: "The voice line closed.",
  line_error: "Ended after a voice line error.",
  server_restart: "Ended when the server restarted.",
  bot_deleted: "Ended when the bot was removed.",
};

export function endReasonMessage(reason: VoiceCallEndReason): string {
  return END_REASON_NOTES[reason];
}

export function formatCallSummaryPost(input: {
  durationSeconds: number;
  transcript: readonly CallCaptionLine[];
  unhandedLines: readonly CallCaptionLine[];
  endReason: VoiceCallEndReason;
  notPassedToBot?: string | null;
  voiceDecisions?: readonly string[];
}): { text: string; context: string } {
  const header = `**Call · ${formatCallDuration(input.durationSeconds)}**`;
  const lines = input.transcript
    .filter((line) => line.text.trim().length > 0)
    .map((line) => `- **${line.speaker === "owner" ? "You" : "Bot"}:** ${line.text.trim()}`);
  const notPassed = input.notPassedToBot?.trim()
    ? `\n\nNot passed to the bot: ${input.notPassedToBot.trim()}`
    : "";
  const body =
    lines.length > 0
      ? `\n\n<details>\n<summary>Transcript (${lines.length} ${lines.length === 1 ? "line" : "lines"})</summary>\n\n${lines.join("\n")}\n\n</details>`
      : "\n\nNo spoken lines were recorded.";
  const unhanded = input.unhandedLines
    .filter((line) => line.text.trim().length > 0)
    .map((line) => `${line.speaker === "owner" ? "Owner" : "Assistant"}: ${line.text.trim()}`);
  const decisions =
    input.voiceDecisions && input.voiceDecisions.length > 0
      ? `Voice approvals recorded during this call:\n${input.voiceDecisions.map((d) => `- ${d}`).join("\n")}`
      : null;
  const contextParts = [
    `A voice call just ended (${formatCallDuration(input.durationSeconds)}; ${END_REASON_NOTES[input.endReason]})`,
    ...(decisions ? [decisions] : []),
    unhanded.length > 0
      ? `Lines from the call that were never handed off to you:\n${unhanded.join("\n")}`
      : "Every spoken request from this call was already handed off to you.",
  ];
  return {
    text: secretRedactor.scrub(`${header}${notPassed}${body}`),
    context: secretRedactor.scrub(contextParts.join("\n\n")),
  };
}

export function fallbackToolLabel(name: string): string {
  const via = /^mcp__([a-z0-9-]+)__(.+)$/.exec(name);
  if (via) {
    const pretty = via[2]!.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    return `${pretty} via ${via[1]}`;
  }
  return name.replace(/_/g, " ");
}
