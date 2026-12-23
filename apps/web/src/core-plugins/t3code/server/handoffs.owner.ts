import { eq } from "drizzle-orm";
import { bots, db } from "../../../server/db";
import {
  conversationBot,
  ownerBot,
  type ConversationOwner,
} from "../../../server/api/bots/bots.owner";
import { sandboxOfConversation } from "./handoffs.sandbox-store";

export async function sandboxOwner(conversation: string): Promise<ConversationOwner | undefined> {
  const state = await sandboxOfConversation(conversation);
  if (!state) return undefined;
  const bot = await db.query.bots.findFirst({
    where: eq(bots.id, state.handoff.botId),
    ...ownerBot,
  });
  return bot
    ? { kind: "coding", bot: conversationBot(bot), handoffId: state.handoff.id }
    : undefined;
}
