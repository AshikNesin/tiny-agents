import type { AgentRuntime } from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import {
  conversationRef,
  findBotRow,
  startBotConversation,
  submitToBot,
  type BotConversationRuntime,
} from "./bots.conversation";
import { previewText } from "./bots.list";
import { updateBotRow } from "./bots.service";
import { announceChatPosted } from "./bots.events";

export function botChannel(rt: BotConversationRuntime & Pick<AgentRuntime, "post">): Channel {
  return {
    async send({ botId, requestId, text }) {
      const { bot } = await submitToBot(botId, { requestId, text }, rt);
      await updateBotRow(botId, {
        lastActivityAt: new Date(),
        lastMessagePreview: previewText(text),
      });
      return { conversationId: Number(bot.conversationId) };
    },

    async post({ botId, requestId, text, context }) {
      const bot = await findBotRow(botId);
      const conversationId = conversationRef(bot.conversationId);
      await rt.post(conversationId, { requestId, text, context });
      await updateBotRow(botId, {
        lastActivityAt: new Date(),
        lastMessagePreview: previewText(text),
      });
      announceChatPosted(String(conversationId));
      return { conversationId };
    },

    async startUnattended({ botId, requestId, text, created, ...run }) {
      const conversationId = conversationRef(
        await startBotConversation(botId, rt, {
          unattended: {
            guidance: run.guidance,
            budgetTokens: run.budgetTokens,
            ...(run.tools ? { tools: run.tools } : {}),
            ...(run.allow?.length ? { allow: run.allow } : {}),
            ...(run.model ? { modelId: run.model } : {}),
          },
        }),
      );
      await created?.(conversationId);
      await rt.submit(conversationId, { requestId, text });
      return { conversationId };
    },
  };
}
