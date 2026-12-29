import { z } from "zod";
import { parseJson } from "@tiny-agents/std";
import type { SideCaller } from "../../../server/api/bots/side-call";
import { scrubAndClamp } from "./calls.text";
import { isCancelCommand } from "./calls.turns";

export type BusyWorkIntent = "steer" | "cancel" | "status";

const BUSY_SYSTEM_PROMPT = [
  "You classify a spoken message from the owner while their bot is already working on a task.",
  "Reply with exactly one lowercase word: steer, cancel, or status.",
  "- cancel: the owner clearly wants to stop, cancel, or abort the bot's running work.",
  "- status: the owner is only asking how the running work is going, whether it is done, or what step it is on.",
  "- steer: any correction, extra instruction, follow-up detail, new direction, or anything uncertain.",
  "When in doubt, reply steer.",
].join("\n");

const CLOSING_SYSTEM_PROMPT = [
  "A voice call just ended. Below are things the owner said that were never handed off to the bot.",
  "Decide whether any of them was a concrete request for the bot to do work (look something up, send or edit something, run a tool, create a task or reminder) rather than small talk, greetings, acknowledgments, or goodbyes.",
  'Reply with JSON only: {"missed": true, "request": "<short verbatim quote of the missed request>"} or {"missed": false}.',
  'When in doubt, reply {"missed": false}.',
].join("\n");

const missedWorkSchema = z.object({
  missed: z.boolean(),
  request: z.string().optional(),
});

function parseBusyWord(raw: string | undefined): BusyWorkIntent {
  if (!raw) return "steer";
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^```[a-z]*\s*/i, "")
    .replace(/```$/i, "")
    .replace(/^["'`\s]+|["'`.,!?\s]+$/g, "");
  if (cleaned === "cancel") return "cancel";
  if (cleaned === "status") return "status";
  return "steer";
}

function stripJsonFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1]!.trim() : trimmed;
}

export async function classifyBusyHandoff(input: {
  sideCaller: SideCaller;
  utterance: string;
  botId: string;
  botModelId?: string;
  timeoutMs: number;
}): Promise<BusyWorkIntent> {
  if (isCancelCommand(input.utterance)) return "cancel";
  try {
    const reply = await input.sideCaller.complete({
      role: "chat_title",
      ...(input.botModelId ? { botModelId: input.botModelId } : {}),
      botId: input.botId,
      timeoutMs: input.timeoutMs,
      label: "voice_call_busy_intent",
      system: BUSY_SYSTEM_PROMPT,
      user: input.utterance,
    });
    return parseBusyWord(reply);
  } catch {
    return "steer";
  }
}

export async function detectMissedWorkRequest(input: {
  sideCaller: SideCaller;
  ownerLines: readonly string[];
  botId: string;
  botModelId?: string;
  timeoutMs: number;
}): Promise<string | null> {
  const cleanLines = input.ownerLines.map((line) => line.trim()).filter(Boolean);
  if (cleanLines.length === 0) return null;
  try {
    const reply = await input.sideCaller.complete({
      role: "chat_title",
      ...(input.botModelId ? { botModelId: input.botModelId } : {}),
      botId: input.botId,
      timeoutMs: input.timeoutMs,
      label: "voice_call_closing_check",
      system: CLOSING_SYSTEM_PROMPT,
      user: cleanLines.map((line) => `- ${line}`).join("\n"),
    });
    if (!reply) return null;
    const parsed = parseJson("Missed work check", stripJsonFence(reply), missedWorkSchema);
    if (!parsed.missed || !parsed.request) return null;
    const text = scrubAndClamp(parsed.request, 280);
    return text || null;
  } catch {
    return null;
  }
}
