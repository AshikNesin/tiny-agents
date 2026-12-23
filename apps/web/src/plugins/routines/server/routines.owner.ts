import { eq } from "drizzle-orm";
import { db, routineRuns, routines } from "../../../server/db";
import {
  conversationBot,
  ownerBot,
  type ConversationOwner,
} from "../../../server/api/bots/bots.owner";

export async function routineConversationOwner(
  conversation: string,
): Promise<ConversationOwner | undefined> {
  const run = await db.query.routineRuns.findFirst({
    where: eq(routineRuns.conversationId, conversation),
    columns: { routineId: true },
  });
  if (!run) return undefined;
  const routine = await db.query.routines.findFirst({
    where: eq(routines.id, run.routineId),
    columns: { id: true },
    with: { bot: ownerBot },
  });
  return routine
    ? { kind: "routine", bot: conversationBot(routine.bot), routineId: routine.id }
    : undefined;
}
