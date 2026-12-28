import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { bots, db, routineRuns, routines } from "../../../server/db";
import { conversationRef } from "../../../server/api/bots/bots.conversation";
import { requireBot } from "../../../server/api/bots/bots.identity";
import { getAgentRuntime } from "../../../server/api/bots/bots.runtime";
import {
  type RecentRoutineRunData,
  type RoutineCheck,
  type RoutineData,
  type RoutineEnds,
  type RoutineRunData,
  type RoutineTroubleData,
  type Schedule,
} from "../contract";
import { parseCheckState } from "./routines.check";
import { fireRoutine } from "./routines.fire";
import { cancelRunning } from "./routines.runs";
import {
  MAX_ROUTINES,
  frequencyProblem,
  isSpentOnce,
  safeParseEnds,
  safeParseSchedule,
  timeZoneOf,
} from "./routines.schedule";
import type { CreateRoutineDTO, UpdateRoutineDTO } from "./routines.schema";
import { armRoutine, disarmRoutine, insertRoutine } from "./routines.store";
import { routinesHost } from "./routines.tick";
import {
  previewFireTimes as previewTimes,
  MAX_PROGRESS_CHARS,
  describeSchedule,
} from "../schedule";
import { announceRoutineHealth } from "../../../server/api/plugin-events";

const routineWithBot = { bot: { columns: { id: true, name: true } } } as const;

type RoutineRow = typeof routines.$inferSelect & { bot: { id: string; name: string } };

function checkOf(value: unknown): RoutineCheck | null {
  return value && typeof value === "object" && "url" in value && typeof value.url === "string"
    ? { url: value.url }
    : null;
}

async function lastTroubles(rows: RoutineRow[]): Promise<Map<string, RoutineTroubleData>> {
  const ids = rows.filter((row) => row.blockedStreak > 0).map((row) => row.id);
  const found = new Map<string, RoutineTroubleData>();
  if (ids.length === 0) return found;
  const runs = await db
    .select({
      routineId: routineRuns.routineId,
      status: routineRuns.status,
      finishedAt: routineRuns.finishedAt,
    })
    .from(routineRuns)
    .where(
      and(
        inArray(routineRuns.routineId, ids),
        inArray(routineRuns.status, ["failed", "needs_you"]),
        isNotNull(routineRuns.finishedAt),
      ),
    )
    .orderBy(desc(routineRuns.finishedAt));
  for (const run of runs) {
    if (found.has(run.routineId) || run.finishedAt === null) continue;
    if (run.status !== "failed" && run.status !== "needs_you") continue;
    found.set(run.routineId, { status: run.status, at: run.finishedAt });
  }
  return found;
}

async function toApiAll(rows: RoutineRow[]): Promise<RoutineData[]> {
  const troubles = await lastTroubles(rows);
  return rows.map((row) => toApi(row, troubles.get(row.id) ?? null));
}

function toApi(row: RoutineRow, lastTrouble: RoutineTroubleData | null): RoutineData {
  const schedule = safeParseSchedule(row.schedule);
  const timeZone = timeZoneOf(row);
  const lastCheckedAt = parseCheckState(row.checkState).lastCheckedAt;
  return {
    id: row.id,
    botId: row.botId,
    botName: row.bot.name,
    name: row.name,
    prompt: row.prompt,
    action: row.action,
    request: row.request,
    schedule: (schedule ?? row.schedule) as Schedule,
    scheduleDescription: schedule ? describeSchedule(schedule, timeZone) : "Unknown schedule",
    tz: row.tz,
    timeZone,
    enabled: row.enabled,
    nextRunAt: row.nextRunAt,
    done: !row.enabled && row.pausedReason === null && isDone(row, schedule),
    blockedStreak: row.blockedStreak,
    lastTrouble,
    pausedReason: row.pausedReason,
    hasHook: row.hookTokenHash !== null,
    progress: row.progress,
    check: checkOf(row.check),
    lastCheckedAt: lastCheckedAt === undefined ? null : new Date(lastCheckedAt),
    tools: row.tools ?? null,
    allowedTools: row.allowedTools ?? [],
    model: row.model,
    ends: safeParseEnds(row.ends) ?? null,
    runCount: row.runCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isDone(row: RoutineRow, schedule: Schedule | undefined): boolean {
  if (schedule && isSpentOnce(schedule, new Date())) return true;
  const ends = safeParseEnds(row.ends);
  if (!ends) return false;
  if ("afterRuns" in ends) return row.runCount >= ends.afterRuns;
  return new Date(ends.until).getTime() <= Date.now();
}

async function findRoutine(id: string): Promise<RoutineRow> {
  const row = await db.query.routines.findFirst({
    where: eq(routines.id, id),
    with: routineWithBot,
  });
  if (!row) throw Boom.notFound("Routine not found");
  return row;
}

async function retireRuns(routineId: string, reason: string): Promise<void> {
  const running = await db
    .select({ conversationId: routineRuns.conversationId })
    .from(routineRuns)
    .where(
      and(
        eq(routineRuns.routineId, routineId),
        eq(routineRuns.status, "running"),
        isNotNull(routineRuns.conversationId),
      ),
    );
  await cancelRunning(routineId, reason);
  for (const { conversationId } of running) {
    try {
      await getAgentRuntime().abort(conversationRef(conversationId!));
    } catch (error) {
      logger.warn({ error, conversationId }, "Failed to stop a retired routine conversation");
    }
  }
}

const unknownBot = () => Boom.badRequest("Bot not found");

const TEST_FAILED = "The routine's test run failed, so it was not kept. The bot's chat says why.";

export async function list(): Promise<RoutineData[]> {
  const rows = await db.query.routines.findMany({
    with: routineWithBot,
    orderBy: [desc(routines.enabled), asc(routines.nextRunAt), desc(routines.createdAt)],
  });
  return toApiAll(rows);
}

export async function get(id: string): Promise<RoutineData> {
  const [routine] = await toApiAll([await findRoutine(id)]);
  return routine!;
}

function assertFutureOnce(schedule: Schedule): void {
  if (isSpentOnce(schedule, new Date())) {
    throw Boom.badRequest("Pick a time in the future for a one-time routine");
  }
}

function assertCanArm(schedule: Schedule): void {
  if (isSpentOnce(schedule, new Date())) {
    throw Boom.badRequest("This one-time routine already ran. Pick a new time to run it again.");
  }
}

function assertFrequency(schedule: Schedule, tz: string | null, check: RoutineCheck | null): void {
  const problem = frequencyProblem(schedule, timeZoneOf({ tz }), check !== null);
  if (problem) throw Boom.badRequest(problem);
}

function assertEnds(ends: RoutineEnds | null | undefined): void {
  if (ends && "until" in ends && new Date(ends.until).getTime() <= Date.now()) {
    throw Boom.badRequest("Pick an end time in the future");
  }
}

export async function create(
  input: CreateRoutineDTO & { sourceKey?: string; allowedTools?: string[] },
): Promise<RoutineData> {
  await requireBot(input.botId, unknownBot);
  assertFutureOnce(input.schedule);
  assertFrequency(input.schedule, input.tz ?? null, input.check ?? null);
  assertEnds(input.ends);
  const count = await db.$count(routines);
  if (count >= MAX_ROUTINES) {
    throw Boom.badRequest(`Routine limit reached (${MAX_ROUTINES})`);
  }
  const { id, created } = await insertRoutine(
    {
      botId: input.botId,
      name: input.name,
      prompt: input.prompt,
      action: input.action,
      request: input.request ?? null,
      schedule: input.schedule,
      tz: input.tz ?? null,
      check: input.check ?? null,
      model: input.model ?? null,
      ends: input.ends ?? null,
      ...(input.allowedTools?.length ? { allowedTools: input.allowedTools } : {}),
      ...(input.sourceKey ? { sourceKey: input.sourceKey } : {}),
    },
    input.enabled,
  );
  if (created && input.test && input.action === "ask") {
    await fireRoutine(routinesHost(), id, new Date(), "test");
    const kept = await db.query.routines.findFirst({
      where: eq(routines.id, id),
      columns: { id: true },
    });
    if (!kept) throw Boom.badRequest(TEST_FAILED);
  }
  return get(id);
}

export async function update(
  id: string,
  input: UpdateRoutineDTO & { allowedTools?: string[] },
): Promise<RoutineData> {
  const row = await findRoutine(id);
  const schedule = input.schedule ?? safeParseSchedule(row.schedule);
  if (!schedule) throw Boom.badRequest("Routine has an invalid schedule");
  if (input.schedule !== undefined) assertFutureOnce(input.schedule);
  const tz = input.tz !== undefined ? input.tz : row.tz;
  const check = input.check !== undefined ? input.check : checkOf(row.check);
  if (input.schedule !== undefined || input.tz !== undefined || input.check !== undefined) {
    assertFrequency(schedule, tz, check);
  }
  assertEnds(input.ends);
  const botChanged = input.botId !== undefined && input.botId !== row.botId;
  if (botChanged) await requireBot(input.botId!, unknownBot);
  const turnsOn = input.enabled === true && !row.enabled;
  if (turnsOn) assertCanArm(schedule);
  const startsOver = input.ends !== undefined || (turnsOn && isDone(row, schedule));
  const promptChanged = input.prompt !== undefined && input.prompt !== row.prompt;
  await db
    .update(routines)
    .set({
      ...(input.botId !== undefined ? { botId: input.botId } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      ...(input.action !== undefined ? { action: input.action } : {}),
      ...(input.request !== undefined ? { request: input.request } : {}),
      ...(input.schedule !== undefined ? { schedule: input.schedule } : {}),
      ...(input.tz !== undefined ? { tz: input.tz } : {}),
      ...(input.check !== undefined
        ? {
            check: input.check,
            ...(check?.url !== checkOf(row.check)?.url ? { checkState: null } : {}),
          }
        : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.ends !== undefined ? { ends: input.ends } : {}),
      ...(startsOver ? { runCount: 0 } : {}),
      ...(input.progress !== undefined ? { progress: input.progress?.trim() || null } : {}),
      ...(promptChanged || botChanged ? { tools: null } : {}),
      ...(botChanged
        ? { allowedTools: null }
        : input.allowedTools !== undefined
          ? { allowedTools: input.allowedTools.length > 0 ? input.allowedTools : null }
          : {}),
      updatedAt: new Date(),
    })
    .where(eq(routines.id, id));
  if (botChanged) await retireRuns(id, "Moved to another bot");
  const rearm =
    input.schedule !== undefined ||
    input.tz !== undefined ||
    input.ends !== undefined ||
    botChanged;
  const wantsEnabled = input.enabled ?? row.enabled;
  if (rearm || wantsEnabled !== row.enabled) {
    if (wantsEnabled) await armRoutine(id);
    else await disarmRoutine(id);
  }
  return get(id);
}

export async function remove(id: string): Promise<void> {
  await findRoutine(id);
  await retireRuns(id, "Routine deleted");
  await db.delete(routines).where(eq(routines.id, id));
  await announceRoutineHealth({ state: "deleted", routineId: id, at: new Date() });
}

export async function pause(id: string): Promise<RoutineData> {
  const row = await findRoutine(id);
  if (row.enabled) await disarmRoutine(id);
  return get(id);
}

export function resume(id: string): Promise<RoutineData> {
  return update(id, { enabled: true });
}

export async function runNow(id: string): Promise<{ runId: string }> {
  await findRoutine(id);
  const fired = await fireRoutine(routinesHost(), id, new Date(), "manual");
  if (fired.kind === "skipped") throw Boom.conflict(`Not started: ${fired.reason}`);
  return { runId: "runId" in fired ? (fired.runId ?? "") : "" };
}

export async function setProgress(id: string, text: string): Promise<void> {
  const note = text.trim();
  await db
    .update(routines)
    .set({ progress: note ? note.slice(0, MAX_PROGRESS_CHARS) : null })
    .where(eq(routines.id, id));
}

export async function listRuns(id: string, limit: number): Promise<RoutineRunData[]> {
  await findRoutine(id);
  return db
    .select({
      id: routineRuns.id,
      routineId: routineRuns.routineId,
      scheduledFor: routineRuns.scheduledFor,
      status: routineRuns.status,
      trigger: routineRuns.trigger,
      requestId: routineRuns.requestId,
      startedAt: routineRuns.startedAt,
      finishedAt: routineRuns.finishedAt,
      output: routineRuns.output,
      error: routineRuns.error,
      conversationId: routineRuns.conversationId,
      tokens: routineRuns.tokens,
    })
    .from(routineRuns)
    .where(eq(routineRuns.routineId, id))
    .orderBy(desc(routineRuns.scheduledFor))
    .limit(limit);
}

export async function recentRuns(limit: number): Promise<RecentRoutineRunData[]> {
  return db
    .select({
      id: routineRuns.id,
      routineId: routineRuns.routineId,
      scheduledFor: routineRuns.scheduledFor,
      status: routineRuns.status,
      trigger: routineRuns.trigger,
      requestId: routineRuns.requestId,
      startedAt: routineRuns.startedAt,
      finishedAt: routineRuns.finishedAt,
      output: routineRuns.output,
      error: routineRuns.error,
      conversationId: routineRuns.conversationId,
      tokens: routineRuns.tokens,
      routineName: routines.name,
      botName: bots.name,
    })
    .from(routineRuns)
    .innerJoin(routines, eq(routines.id, routineRuns.routineId))
    .innerJoin(bots, eq(bots.id, routines.botId))
    .orderBy(desc(routineRuns.scheduledFor))
    .limit(limit);
}

export function previewFireTimes(routine: RoutineData, from: Date, count = 3): Date[] {
  const schedule = safeParseSchedule(routine.schedule);
  if (!schedule) return [];
  return previewTimes(schedule, from, routine.timeZone, count);
}
