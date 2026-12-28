import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { createId } from "@groot/core/utils/id.utils";
import { db, routineRuns, routines } from "../../../server/db";
import {
  type RoutineAction,
  type RoutineCheck,
  type RoutineEnds,
  type Schedule,
} from "../contract";
import { safeParseSchedule, timeZoneOf } from "./routines.schedule";
import { isClockSchedule, nextOccurrence } from "../schedule";

const FAILURES_BEFORE_PAUSE = 3;
const PAUSED_REASON_CHARS = 500;

function firstRunAt(schedule: Schedule, timeZone: string, now: Date): Date | null {
  if (!isClockSchedule(schedule)) return null;
  if (schedule.kind === "once") return new Date(schedule.at);
  return nextOccurrence(schedule, now, timeZone);
}

export interface NewRoutine {
  botId: string;
  name: string;
  prompt: string;
  action: RoutineAction;
  request?: string | null;
  schedule: Schedule;
  tz?: string | null;
  check?: RoutineCheck | null;
  model?: string | null;
  ends?: RoutineEnds | null;
  allowedTools?: string[];
  sourceKey?: string;
}

export async function insertRoutine(
  fields: NewRoutine,
  enabled: boolean,
  now: Date = new Date(),
): Promise<{ id: string; created: boolean }> {
  const id = createId();
  const nextRunAt = enabled
    ? firstRunAt(fields.schedule, timeZoneOf({ tz: fields.tz ?? null }), now)
    : null;
  const [row] = await db
    .insert(routines)
    .values({ id, ...fields, enabled, nextRunAt })
    .onConflictDoNothing({ target: routines.sourceKey })
    .returning({ id: routines.id });
  if (row) return { id: row.id, created: true };
  const existing = fields.sourceKey
    ? await db.query.routines.findFirst({
        where: eq(routines.sourceKey, fields.sourceKey),
        columns: { id: true },
      })
    : undefined;
  if (!existing) throw new Error("The routine could not be stored");
  return { id: existing.id, created: false };
}

export async function armRoutine(id: string, now: Date = new Date()): Promise<void> {
  const row = await db.query.routines.findFirst({
    where: eq(routines.id, id),
    columns: { schedule: true, tz: true },
  });
  const schedule = row ? safeParseSchedule(row.schedule) : undefined;
  if (!row || !schedule) return;
  await db
    .update(routines)
    .set({
      enabled: true,
      nextRunAt: firstRunAt(schedule, timeZoneOf(row), now),
      blockedStreak: 0,
      pausedReason: null,
    })
    .where(eq(routines.id, id));
}

export async function disarmRoutine(id: string, pausedReason: string | null = null): Promise<void> {
  await db
    .update(routines)
    .set({ enabled: false, nextRunAt: null, pausedReason })
    .where(eq(routines.id, id));
}

export async function recordTrouble(
  id: string,
  reason: string,
): Promise<{ streak: number; pausedReason: string | null }> {
  return db.transaction((tx) => {
    const row = tx
      .select({ enabled: routines.enabled, blockedStreak: routines.blockedStreak })
      .from(routines)
      .where(eq(routines.id, id))
      .get();
    if (!row) return { streak: 0, pausedReason: null };
    const streak = row.blockedStreak + 1;
    const pause = row.enabled && streak >= FAILURES_BEFORE_PAUSE;
    const pausedReason = pause
      ? `Paused after ${streak} runs in a row went wrong. Last: ${reason}`.slice(
          0,
          PAUSED_REASON_CHARS,
        )
      : null;
    tx.update(routines)
      .set({
        blockedStreak: streak,
        ...(pause ? { enabled: false, nextRunAt: null, pausedReason } : {}),
      })
      .where(eq(routines.id, id))
      .run();
    return { streak, pausedReason };
  });
}

export async function troubleBefore(
  routineId: string,
  runId: string,
): Promise<"failed" | "needs_you" | null> {
  const row = await db
    .select({ status: routineRuns.status })
    .from(routineRuns)
    .where(
      and(
        eq(routineRuns.routineId, routineId),
        ne(routineRuns.id, runId),
        inArray(routineRuns.status, ["failed", "needs_you"]),
      ),
    )
    .orderBy(desc(routineRuns.finishedAt))
    .limit(1)
    .get();
  return row?.status === "failed" || row?.status === "needs_you" ? row.status : null;
}

export async function clearTrouble(id: string): Promise<void> {
  await db.update(routines).set({ blockedStreak: 0 }).where(eq(routines.id, id));
}

export async function saveCheckState(id: string, state: unknown): Promise<void> {
  await db.update(routines).set({ checkState: state }).where(eq(routines.id, id));
}

export async function saveTools(id: string, tools: string[] | null): Promise<void> {
  await db.update(routines).set({ tools }).where(eq(routines.id, id));
}

export async function moveSlot(
  id: string,
  expected: Date,
  next: Date | null,
  enabled: boolean,
): Promise<boolean> {
  const moved = await db
    .update(routines)
    .set({ nextRunAt: next, enabled })
    .where(and(eq(routines.id, id), eq(routines.nextRunAt, expected)))
    .returning({ id: routines.id });
  return moved.length === 1;
}
