import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import { db, routineRuns, routines } from "../../../server/db";
import type { RoutineRunCard } from "../../../shared/bot-stream";
import { publishBotChatEvent } from "../../../server/api/bots/bots.events";

export type { RoutineRunCard };

const CHAT_CARDS = 50;

const CARD_STATUSES: RoutineRunCard["status"][] = ["failed", "needs_you"];

type CardRow = {
  id: string;
  routineId: string;
  status: string;
  trigger: string;
  scheduledFor: Date;
  finishedAt: Date | null;
  output: string | null;
  error: string | null;
  routineName: string;
};

function toCard(row: CardRow & { finishedAt: Date }): RoutineRunCard {
  return {
    id: row.id,
    routineId: row.routineId,
    routineName: row.routineName,
    status: row.status as RoutineRunCard["status"],
    trigger: row.trigger as RoutineRunCard["trigger"],
    scheduledFor: row.scheduledFor.toISOString(),
    finishedAt: row.finishedAt.toISOString(),
    output: row.output,
    error: row.error,
  };
}

const cardColumns = {
  id: routineRuns.id,
  routineId: routineRuns.routineId,
  status: routineRuns.status,
  trigger: routineRuns.trigger,
  scheduledFor: routineRuns.scheduledFor,
  finishedAt: routineRuns.finishedAt,
  output: routineRuns.output,
  error: routineRuns.error,
  routineName: routines.name,
  botId: routines.botId,
} as const;

export async function chatCards(
  botId: string,
  since: Date,
  limit = CHAT_CARDS,
  until?: Date,
): Promise<RoutineRunCard[]> {
  const rows = await db
    .select(cardColumns)
    .from(routineRuns)
    .innerJoin(routines, eq(routineRuns.routineId, routines.id))
    .where(
      and(
        eq(routines.botId, botId),
        inArray(routineRuns.status, CARD_STATUSES),
        gte(routineRuns.finishedAt, since),
        until ? lt(routineRuns.finishedAt, until) : undefined,
      ),
    )
    .orderBy(desc(routineRuns.finishedAt))
    .limit(limit);
  return rows.reverse().map((row) => toCard({ ...row, finishedAt: row.finishedAt! }));
}

async function publishRunCard(runId: string): Promise<void> {
  try {
    const [row] = await db
      .select(cardColumns)
      .from(routineRuns)
      .innerJoin(routines, eq(routineRuns.routineId, routines.id))
      .where(eq(routineRuns.id, runId))
      .limit(1);
    if (!row || !row.finishedAt) return;
    if (!CARD_STATUSES.includes(row.status as RoutineRunCard["status"])) return;
    const card = toCard({ ...row, finishedAt: row.finishedAt });
    publishBotChatEvent(row.botId, { type: "routine-run", run: card });
  } catch (error) {
    logger.warn({ error, runId }, "Failed to publish a routine run card");
  }
}

export function announceTrouble(runId: string): void {
  void publishRunCard(runId);
}
