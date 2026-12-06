import type { Channel } from "@tiny-agents/plugin";
import { submitToBot, type BotConversationRuntime } from "./bots.conversation";
import { previewText } from "./bots.list";
import { updateBotRow } from "./bots.service";

export function botChannel(rt: BotConversationRuntime): Channel {
  return {
    async send({ botId, requestId, text }) {
      const { bot } = await submitToBot(botId, { requestId, text }, rt);
      await updateBotRow(botId, {
        lastActivityAt: new Date(),
        lastMessagePreview: previewText(text),
      });
      return { conversationId: Number(bot.conversationId) };
    },
  };
}
