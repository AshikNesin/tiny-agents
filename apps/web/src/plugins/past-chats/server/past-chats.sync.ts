import { and, eq, notInArray } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import type { AgentRuntime } from "@tiny-agents/agent";
import { botChats, chatLog, db } from "../../../server/db";
import { conversationRef } from "../../../server/api/bots/bots.conversation";
import { conversationBot, ownerBot } from "../../../server/api/bots/bots.owner";
import { pruneChatLog, syncConversation } from "./past-chats.log";

export type ChatReader = Pick<AgentRuntime, "readChat">;

interface CaughtUp {
  conversations: number;
  inserted: number;
  pruned: number;
}

export interface ChatLogSync {
  copy(botId: string, conversationId: string): Promise<void>;
  catchUp(): Promise<CaughtUp>;
  stop(): Promise<void>;
}

function leftToTheCaller(): void {}

export function createChatLogSync(runtime: ChatReader): ChatLogSync {
  let stopped = false;
  let tail: Promise<unknown> = Promise.resolve();

  function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
    const run = tail.then(work);
    tail = run.catch(leftToTheCaller);
    return run;
  }

  const copy = (botId: string, conversationId: string) =>
    oneAtATime(async () => {
      const { messages } = await runtime.readChat(conversationRef(conversationId));
      return syncConversation(botId, conversationId, messages);
    });

  async function catchUp(): Promise<CaughtUp> {
    const result = { conversations: 0, inserted: 0, pruned: pruneChatLog() };
    const rows = await db.query.bots.findMany({
      ...ownerBot,
      columns: { ...ownerBot.columns, conversationId: true },
    });
    for (const row of rows) {
      if (!conversationBot(row).memoryEnabled) continue;
      const unlogged = await db
        .select({ conversationId: botChats.conversationId })
        .from(botChats)
        .where(
          and(
            eq(botChats.botId, row.id),
            notInArray(
              botChats.conversationId,
              db.select({ id: chatLog.conversationId }).from(chatLog),
            ),
          ),
        );
      for (const conversationId of [row.conversationId, ...unlogged.map((c) => c.conversationId)]) {
        if (stopped) return result;
        try {
          const { inserted } = await copy(row.id, conversationId);
          result.inserted += inserted;
          result.conversations += 1;
        } catch (error) {
          logger.warn({ error, conversationId }, "Could not copy a chat into the search log");
        }
      }
    }
    return result;
  }

  return {
    copy: async (botId, conversationId) => {
      await copy(botId, conversationId);
    },
    catchUp,
    async stop() {
      stopped = true;
      await tail;
    },
  };
}
