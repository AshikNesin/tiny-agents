import { logger } from "@groot/core/logger";
import { gatedCall } from "@tiny-agents/agent/wire";
import type { SideCaller } from "./side-call";
import { app } from "../../app-root";

const INTENT_MAX = 80;

const ARGS_CHARS = 2_000;
const INTENT_TIMEOUT_MS = 3_000;
const CACHE_LIMIT = 500;

export interface IntentCall {
  id: string;
  name: string;
  args?: Record<string, unknown>;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function statedIntent(call: IntentCall): string | null {
  const { args } = gatedCall(call);
  const intent = typeof args.intent === "string" ? oneLine(args.intent) : "";
  return intent ? intent.slice(0, INTENT_MAX * 2) : null;
}

export function intentPrompt(call: IntentCall): { system: string; user: string } {
  const { name, args } = gatedCall(call);
  return {
    system:
      "You tell a person, in one line, what an AI agent's tool call is about to do, so they can approve it. " +
      "Reply with one imperative sentence of at most 12 words, in plain English, naming the concrete target " +
      "(site, file, folder, command or service). No code, no quotes, no tool names, no trailing period, no preamble. " +
      'Examples: "Open nesin.io/orukey to check the deployed page", "Run the bot-avatar tests in the tiny-agents checkout".',
    user: `Tool: ${name}\nArguments:\n${JSON.stringify(args, null, 1).slice(0, ARGS_CHARS)}\n\nOne line:`,
  };
}

export function cleanIntent(raw: string): string | null {
  const line = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .split("\n")
    .map((part) => part.trim())
    .find(Boolean);
  if (!line) return null;
  const intent = oneLine(
    line
      .replace(/^(intent|one line|line)\s*:\s*/i, "")
      .replace(/^[*_#"'`“‘\s]+|[*_"'`”’\s]+$/g, "")
      .replace(/[.。]+$/, ""),
  );
  if (!intent || /[{};]|=>/.test(intent)) return null;
  return intent.length > INTENT_MAX ? `${intent.slice(0, INTENT_MAX - 1).trimEnd()}…` : intent;
}

async function askModel(
  call: IntentCall,
  bot: { id: string; modelId: string | null },
  sideCaller: SideCaller,
): Promise<string | null> {
  try {
    const text = await sideCaller.complete({
      role: "chat_title",
      ...(bot.modelId ? { botModelId: bot.modelId } : {}),
      ...intentPrompt(call),
      timeoutMs: INTENT_TIMEOUT_MS,
      label: "Tool intent",
      botId: bot.id,
      context: { callId: call.id, tool: call.name },
    });
    return text === undefined ? null : cleanIntent(text);
  } catch (error) {
    logger.warn({ error, callId: call.id }, "Tool intent skipped after error");
    return null;
  }
}

export async function writeIntent(
  call: IntentCall,
  bot: { id: string; modelId: string | null },
  sideCaller: SideCaller | undefined = app().sideCaller,
): Promise<string | null> {
  const stated = statedIntent(call);
  if (stated) return stated;
  if (!sideCaller) return null;
  const written = app().toolIntents;
  const key = `${bot.id}:${call.id}`;
  const cached = written.get(key);
  if (cached) return cached;
  const pending = askModel(call, bot, sideCaller).then((intent) => {
    if (intent === null) written.delete(key);
    return intent;
  });
  written.set(key, pending);
  if (written.size > CACHE_LIMIT) written.delete(written.keys().next().value!);
  return pending;
}
