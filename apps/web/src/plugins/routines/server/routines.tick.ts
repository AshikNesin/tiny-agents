import { and, asc, eq, isNotNull, isNull, lte } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import { registerJobHandler } from "@groot/jobs/server/worker";
import { scheduleJob } from "@groot/jobs/server/queue";
import { db, routineEvents, routineRuns, routines } from "../../../server/db";
import { fireRoutine, type RoutinesHost } from "./routines.fire";
import { hookCapFreesAt } from "./routines.hooks";
import { hasRunningRun, insertRun } from "./routines.runs";
import {
  endsReached,
  formatLateness,
  nextAfter,
  safeParseEnds,
  safeParseSchedule,
  timeZoneOf,
  withinGrace,
} from "./routines.schedule";
import { moveSlot } from "./routines.store";
import { app } from "../../../server/app-root";

const ROUTINES_TICK_JOB = "routines-tick";
const EVERY_MINUTE = "* * * * *";

export function setRoutinesHost(next: RoutinesHost | undefined): void {
  app().routinesHost = next;
}

export function routinesHost(): RoutinesHost {
  const host = app().routinesHost;
  if (!host) throw new Error("The routines plugin has not started");
  return host;
}

export interface TickResult {
  fired: number;
  skipped: number;
}

async function claim(
  row: { id: string; schedule: unknown; tz: string | null; ends: unknown; runCount: number },
  due: Date,
  now: Date,
): Promise<boolean> {
  const schedule = safeParseSchedule(row.schedule);
  if (!schedule) {
    logger.warn({ routineId: row.id }, "Routine has an unparsable schedule; pausing it");
    return moveSlot(row.id, due, null, false).then(() => false);
  }
  const timeZone = timeZoneOf(row);
  let next = nextAfter(schedule, timeZone, now);
  if (endsReached(safeParseEnds(row.ends), row.runCount, next)) next = null;
  return moveSlot(row.id, due, next, next !== null);
}

async function fireDue(host: RoutinesHost, now: Date, result: TickResult): Promise<void> {
  const due = await db
    .select({
      id: routines.id,
      schedule: routines.schedule,
      tz: routines.tz,
      ends: routines.ends,
      runCount: routines.runCount,
      nextRunAt: routines.nextRunAt,
    })
    .from(routines)
    .where(and(eq(routines.enabled, true), lte(routines.nextRunAt, now)))
    .orderBy(asc(routines.nextRunAt));
  for (const row of due) {
    const scheduledFor = row.nextRunAt!;
    try {
      if (!(await claim(row, scheduledFor, now))) continue;
      const schedule = safeParseSchedule(row.schedule)!;
      if (!withinGrace(schedule, timeZoneOf(row), scheduledFor, now)) {
        const late = Math.floor((now.getTime() - scheduledFor.getTime()) / 60_000);
        insertRun(
          { routineId: row.id, scheduledFor, trigger: "schedule" },
          "skipped",
          { error: `Skipped: it would have started ${formatLateness(late)} late.` },
          now,
        );
        result.skipped += 1;
        continue;
      }
      const fired = await fireRoutine(host, row.id, scheduledFor, "schedule", now);
      if (fired.kind === "started") result.fired += 1;
      else if (fired.kind === "skipped") result.skipped += 1;
    } catch (error) {
      logger.warn({ error, routineId: row.id }, "A routine failed to fire");
    }
  }
}

async function fireHooks(host: RoutinesHost, now: Date, result: TickResult): Promise<void> {
  const waiting = await db
    .selectDistinct({ routineId: routineEvents.routineId })
    .from(routineEvents)
    .innerJoin(routines, eq(routines.id, routineEvents.routineId))
    .where(and(isNull(routineEvents.runId), eq(routines.enabled, true)));
  for (const { routineId } of waiting) {
    try {
      if (await fireHook(host, routineId, now)) result.fired += 1;
    } catch (error) {
      logger.warn({ error, routineId }, "A routine's webhook run failed to start");
    }
  }
}

async function fireHook(host: RoutinesHost, routineId: string, now: Date): Promise<boolean> {
  if (hasRunningRun(routineId)) return false;
  if (await hookCapFreesAt(routineId, now)) return false;
  const latest = await db.query.routineRuns.findFirst({
    where: and(eq(routineRuns.routineId, routineId), isNotNull(routineRuns.scheduledFor)),
    orderBy: (run, { desc }) => desc(run.scheduledFor),
    columns: { scheduledFor: true },
  });
  const scheduledFor =
    latest && latest.scheduledFor.getTime() >= now.getTime()
      ? new Date(latest.scheduledFor.getTime() + 1)
      : now;
  const fired = await fireRoutine(host, routineId, scheduledFor, "webhook", now);
  return fired.kind === "started";
}

export function kickHook(routineId: string, now: Date): void {
  const host = app().routinesHost;
  if (!host) return;
  void fireHook(host, routineId, now).catch((error: unknown) =>
    logger.warn({ error, routineId }, "A routine's webhook run failed to start"),
  );
}

export async function tickRoutines(
  host: RoutinesHost,
  now: Date = new Date(),
): Promise<TickResult> {
  const result: TickResult = { fired: 0, skipped: 0 };
  await fireDue(host, now, result);
  await fireHooks(host, now, result);
  return result;
}

export function registerRoutineJobs(): void {
  registerJobHandler(ROUTINES_TICK_JOB, async () => {
    const host = app().routinesHost;
    if (!host) return;
    await tickRoutines(host);
  });
}

export function scheduleRoutinesTick(): Promise<unknown> {
  return scheduleJob(ROUTINES_TICK_JOB, null, EVERY_MINUTE);
}
