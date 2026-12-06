import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { logger } from "@groot/core/logger";
import { finishedReplyTo, type FinishedReply } from "@tiny-agents/agent";
import type { Channel, TurnEnded } from "@tiny-agents/plugin";
import type { AppEnv } from "../../env";

export interface TelegramConfig {
  token: string;
  secret: string;
  botId: string;
  chats: ReadonlySet<number>;
}

const REQUIRED = ["TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_BOT_ID", "TELEGRAM_CHAT_IDS"] as const;
const SECRET = /^[\w-]{16,256}$/;
const TELEGRAM_TEXT_LIMIT = 4096;

export function telegramConfig(env: AppEnv): TelegramConfig | undefined {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return undefined;
  const missing = REQUIRED.filter((key) => !env[key]);
  if (missing.length > 0) {
    throw new Error(
      `TELEGRAM_BOT_TOKEN is set, so the Telegram channel also needs ${missing.join(", ")}. Set them, or unset TELEGRAM_BOT_TOKEN.`,
    );
  }
  const secret = env.TELEGRAM_WEBHOOK_SECRET ?? "";
  if (!SECRET.test(secret)) {
    throw new Error(
      "TELEGRAM_WEBHOOK_SECRET must be 16 to 256 letters, digits, _ or -, the secret_token you pass to Telegram's setWebhook.",
    );
  }
  const chats = (env.TELEGRAM_CHAT_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .map(Number);
  if (chats.length === 0 || chats.some((id) => !Number.isSafeInteger(id))) {
    throw new Error(
      "TELEGRAM_CHAT_IDS must list the chat ids allowed to talk to the bot, e.g. 12345,-1009876.",
    );
  }
  return { token, secret, botId: env.TELEGRAM_BOT_ID ?? "", chats: new Set(chats) };
}

const updateSchema = z.looseObject({
  update_id: z.number(),
  message: z
    .looseObject({ chat: z.looseObject({ id: z.number() }), text: z.string().optional() })
    .optional(),
});

function replyText(reply: FinishedReply): string {
  if (reply.text.trim()) return reply.text;
  if (reply.error) return `The bot stopped with an error: ${reply.error}`;
  return "The bot finished without a reply. Open tiny-agents to see what it did.";
}

function chunks(text: string): string[] {
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += TELEGRAM_TEXT_LIMIT) {
    parts.push(text.slice(start, start + TELEGRAM_TEXT_LIMIT));
  }
  return parts;
}

async function sendToTelegram(token: string, chatId: number, text: string): Promise<void> {
  for (const part of chunks(text)) {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: part }),
    });
    if (!response.ok) throw new Error(`Telegram refused the reply with HTTP ${response.status}`);
  }
}

interface Waiting {
  chatId: number;
  conversationId?: number;
}

export interface TelegramBridge {
  accepts(secretHeader: string | undefined): boolean;
  receive(body: unknown): Promise<boolean>;
  turnEnded(turn: TurnEnded): Promise<void>;
}

export function createTelegramBridge(config: TelegramConfig, channel: Channel): TelegramBridge {
  const waiting = new Map<string, Waiting>();
  const expected = Buffer.from(config.secret);
  return {
    accepts(secretHeader) {
      const given = Buffer.from(secretHeader ?? "");
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
    async receive(body) {
      const update = updateSchema.safeParse(body);
      if (!update.success) return false;
      const message = update.data.message;
      if (!message?.text || !config.chats.has(message.chat.id)) return false;
      const requestId = `telegram-${update.data.update_id}`;
      if (waiting.has(requestId)) return false;
      const entry: Waiting = { chatId: message.chat.id };
      waiting.set(requestId, entry);
      try {
        const sent = await channel.send({ botId: config.botId, requestId, text: message.text });
        entry.conversationId = sent.conversationId;
      } catch (error) {
        waiting.delete(requestId);
        throw error;
      }
      return true;
    },
    async turnEnded({ conversationId, chat }) {
      const candidates = [...waiting].filter(
        ([, entry]) =>
          entry.conversationId === undefined || entry.conversationId === conversationId,
      );
      if (candidates.length === 0) return;
      const state = await chat();
      for (const [requestId, entry] of candidates) {
        const outcome = finishedReplyTo(state, requestId);
        if (outcome.status === "pending") continue;
        if (outcome.status === "unknown") {
          if (entry.conversationId === conversationId) waiting.delete(requestId);
          continue;
        }
        waiting.delete(requestId);
        await sendToTelegram(config.token, entry.chatId, replyText(outcome.reply)).catch(
          (error: unknown) => logger.warn({ error }, "Telegram: a reply could not be sent"),
        );
      }
    },
  };
}
