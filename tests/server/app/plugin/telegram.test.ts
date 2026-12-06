import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createTestApp } from "../../helpers";
import { telegramPlugin } from "../../../../apps/web/src/server/api/telegram/telegram.plugin";
import { startSettledPipeline } from "../../../../apps/web/src/server/api/bots/bots.settled";
import { startPlugins } from "../../../../apps/web/src/server/plugins";
import { closeAppRuntime, openAppRuntime, resetAppTables, seedBot, until } from "../../fixtures";
import { useFreshTestDatabase } from "../../fixtures/test-db";

const SECRET = "a-webhook-secret-of-some-length";
const OWNER_CHAT = 4242;
const app = createTestApp();
const cleanup: (() => unknown)[] = [];
const fetchSpy = vi.spyOn(globalThis, "fetch");
let sent: { url: string; body: { chat_id: number; text: string } }[] = [];

beforeEach(async () => {
  await useFreshTestDatabase();
  await resetAppTables();
  sent = [];
  fetchSpy.mockImplementation(async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ ok: true }));
  });
});

afterEach(async () => {
  for (const step of cleanup.splice(0).reverse()) await step();
  vi.unstubAllEnvs();
  fetchSpy.mockReset();
  await closeAppRuntime();
});

async function startTelegram() {
  const runtime = await openAppRuntime();
  const bot = await seedBot({ name: "Pocket" });
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:token");
  vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("TELEGRAM_BOT_ID", bot.id);
  vi.stubEnv("TELEGRAM_CHAT_IDS", `${OWNER_CHAT}, -100777`);
  const plugins = startPlugins({ runtime, sideCaller: undefined }, [telegramPlugin]);
  const stopSettled = startSettledPipeline(runtime, { listeners: plugins.listeners });
  cleanup.push(() => plugins.stop(), stopSettled);
  return { runtime, bot };
}

function update(updateId: number, chatId: number, text: string, secret = SECRET) {
  return app.request("/api/v1/telegram/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret },
    body: JSON.stringify({ update_id: updateId, message: { chat: { id: chatId }, text } }),
  });
}

describe("telegram channel plugin", () => {
  it("hands an allowed chat's message to the bot and sends the bot's reply back to that chat", async () => {
    const { runtime, bot } = await startTelegram();

    const response = await update(1, OWNER_CHAT, "what is on today?");

    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ accepted: true });
    await until(() => sent.length > 0, "the reply sent to Telegram");
    expect(sent).toEqual([
      {
        url: "https://api.telegram.org/bot123:token/sendMessage",
        body: { chat_id: OWNER_CHAT, text: "Echo: what is on today?" },
      },
    ]);
    const chat = await runtime.readChat(Number(bot.conversationId));
    expect(chat.messages.map((message) => message.text)).toEqual([
      "what is on today?",
      "Echo: what is on today?",
    ]);
  });

  it("refuses a delivery without the webhook's secret token", async () => {
    const { runtime, bot } = await startTelegram();

    const response = await update(2, OWNER_CHAT, "hello", "not-the-secret");

    expect(response.status).toBe(401);
    expect((await runtime.readChat(Number(bot.conversationId))).messages).toEqual([]);
  });

  it("ignores a chat that is not on TELEGRAM_CHAT_IDS", async () => {
    const { runtime, bot } = await startTelegram();

    const response = await update(3, 999, "let me in");

    expect((await response.json()).data).toEqual({ accepted: false });
    expect((await runtime.readChat(Number(bot.conversationId))).messages).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("answers 404 while no Telegram channel is set up", async () => {
    const runtime = await openAppRuntime();
    const plugins = startPlugins({ runtime, sideCaller: undefined }, [telegramPlugin]);
    cleanup.push(() => plugins.stop());

    expect((await update(4, OWNER_CHAT, "hello")).status).toBe(404);
  });

  it("will not start with a bot token but no allowed chats", async () => {
    const runtime = await openAppRuntime();
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:token");
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("TELEGRAM_BOT_ID", "bot-1");

    expect(() => startPlugins({ runtime, sideCaller: undefined }, [telegramPlugin])).toThrow(
      "TELEGRAM_BOT_TOKEN is set, so the Telegram channel also needs TELEGRAM_CHAT_IDS. Set them, or unset TELEGRAM_BOT_TOKEN.",
    );
  });
});
