import { eq } from "drizzle-orm";
import { db, routineRuns, routines } from "../../db";
import { conversationBot, ownerBot, type ConversationOwner } from "../bots/bots.owner";

export async function routineConversationOwner(
  conversation: string,
): Promise<ConversationOwner | undefined> {
  const run = await db.query.routineRuns.findFirst({
    where: eq(routineRuns.conversationId, conversation),
    columns: { routineId: true },
  });
  const routine = await db.query.routines.findFirst({
    where: run ? eq(routines.id, run.routineId) : eq(routines.conversationId, conversation),
    columns: { id: true },
    with: { bot: ownerBot },
  });
  return routine
    ? { kind: "routine", bot: conversationBot(routine.bot), routineId: routine.id }
    : undefined;
}
