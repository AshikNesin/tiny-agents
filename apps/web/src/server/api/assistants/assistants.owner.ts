import { eq } from "drizzle-orm";
import { assistants, db } from "../../db";
import { conversationBot, ownerBot, type ConversationOwner } from "../bots/bots.owner";

export async function assistantConversationOwner(
  conversation: string,
): Promise<ConversationOwner | undefined> {
  const assistant = await db.query.assistants.findFirst({
    where: eq(assistants.conversationId, conversation),
    columns: { clientId: true },
    with: { bot: ownerBot },
  });
  return assistant?.bot
    ? { kind: "outside", bot: conversationBot(assistant.bot), caller: assistant.clientId }
    : undefined;
}
