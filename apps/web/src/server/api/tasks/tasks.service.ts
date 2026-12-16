import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { app } from "../../app-root";
import { botSelfStarts, db, tasks } from "../../db";
import { offerAgain, selfStartLimit, type SelfStartKind } from "../../../shared/checkin";
import { option } from "../options/options";
import type { TaskStatus } from "../../../shared/machines/task";
import type { TaskPriority } from "../../../shared/api/tasks";
import type { TaskOrigin } from "../../../shared/task-state";

export interface TaskRow {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  botId: string | null;
  conversationId: string | null;
  origin: TaskOrigin;
  result: string | null;
  trouble: string | null;
  waitingFor: string | null;
  followedUpAt: Date | null;
  closeProposed: boolean;
  rank: number;
}

export interface NewTask {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueAt?: Date | null;
  sourceKey?: string;
  botId?: string;
  origin?: TaskOrigin;
  held?: boolean;
  rank?: number;
}

export type TaskPatch = Partial<
  Pick<NewTask, "title" | "description" | "priority" | "dueAt" | "status">
>;

type DbTask = typeof tasks.$inferSelect;

const DISMISSED_KEPT = 30;

export function onTasksChanged(listener: () => void): () => void {
  const listeners = app().taskListeners;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceTasksChanged(): void {
  for (const listener of Array.from(app().taskListeners)) {
    try {
      listener();
    } catch (error) {
      logger.warn({ error }, "A tasks listener failed");
    }
  }
}

function announcedIf(changed: boolean): boolean {
  if (changed) announceTasksChanged();
  return changed;
}

function toRow(row: DbTask): TaskRow {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority as TaskPriority,
    dueAt: row.dueAt,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    botId: row.botId,
    conversationId: row.conversationId,
    origin: row.origin,
    result: row.result,
    trouble: row.trouble,
    waitingFor: row.waitingFor,
    followedUpAt: row.followedUpAt,
    closeProposed: row.closeProposed,
    rank: row.rank,
  };
}

export async function listTasks(filter: { status?: TaskStatus } = {}): Promise<TaskRow[]> {
  const rows = await db
    .select()
    .from(tasks)
    .where(
      and(
        isNull(tasks.dismissedAt),
        eq(tasks.held, false),
        filter.status ? eq(tasks.status, filter.status) : undefined,
      ),
    )
    .orderBy(asc(tasks.dueAt), desc(tasks.createdAt));
  return rows.map(toRow);
}

export interface Dismissed {
  title: string;
  reason: string | null;
}

export async function dismissedSuggestions(botId: string, now: Date): Promise<Dismissed[]> {
  const rows = await db
    .select({ title: tasks.title, reason: tasks.dismissReason, at: tasks.dismissedAt })
    .from(tasks)
    .where(and(eq(tasks.botId, botId), isNotNull(tasks.dismissedAt)))
    .orderBy(desc(tasks.dismissedAt))
    .limit(DISMISSED_KEPT);
  return rows
    .filter((row) => !offerAgain(row.reason, row.at, now))
    .map((row) => ({ title: row.title, reason: row.reason }));
}

export async function suggestionsSince(since: Date): Promise<number> {
  return db.$count(
    tasks,
    and(eq(tasks.origin, "suggestion"), eq(tasks.held, false), gte(tasks.createdAt, since)),
  );
}

export async function heldSuggestions(): Promise<{ botId: string | null; title: string }[]> {
  return db
    .select({ botId: tasks.botId, title: tasks.title })
    .from(tasks)
    .where(and(eq(tasks.held, true), isNull(tasks.dismissedAt)));
}

export async function releaseHeld(limit: number, now: Date): Promise<number> {
  if (limit <= 0) return 0;
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.held, true), isNull(tasks.dismissedAt)))
    .orderBy(desc(tasks.rank), asc(tasks.createdAt))
    .limit(limit);
  if (rows.length === 0) return 0;
  await db
    .update(tasks)
    .set({ held: false, createdAt: now })
    .where(
      inArray(
        tasks.id,
        rows.map((row) => row.id),
      ),
    );
  announceTasksChanged();
  return rows.length;
}

export async function mayStartItself(since: Date): Promise<boolean> {
  const limit = selfStartLimit(option("selfStartsPerDay"));
  return (await db.$count(botSelfStarts, gte(botSelfStarts.createdAt, since))) < limit;
}

export async function recordSelfStart(botId: string, kind: SelfStartKind, at: Date): Promise<void> {
  await db.insert(botSelfStarts).values({ botId, kind, createdAt: at });
}

export async function dismissTask(id: string, reason: string | null): Promise<boolean> {
  const dismissed = await db
    .update(tasks)
    .set({ dismissedAt: new Date(), dismissReason: reason })
    .where(and(eq(tasks.id, id), isNull(tasks.conversationId), isNotNull(tasks.botId)))
    .returning({ id: tasks.id });
  return announcedIf(dismissed.length > 0);
}

export interface TaskWork {
  conversationId?: string;
  followedUpAt?: Date;
  result?: string | null;
  trouble?: string | null;
  waitingFor?: string | null;
  closeProposed?: boolean;
}

export async function recordTaskWork(id: string, work: TaskWork): Promise<void> {
  await db.update(tasks).set(work).where(eq(tasks.id, id));
  announceTasksChanged();
}

export async function reopenTask(id: string, options: { start?: boolean } = {}): Promise<void> {
  await db
    .update(tasks)
    .set({
      status: options.start
        ? "in_progress"
        : sql<TaskStatus>`CASE WHEN ${tasks.status} = 'done' THEN 'in_progress' ELSE ${tasks.status} END`,
      completedAt: null,
      trouble: null,
      waitingFor: null,
      closeProposed: false,
    })
    .where(eq(tasks.id, id));
  announceTasksChanged();
}

export async function reassignTask(id: string, botId: string): Promise<void> {
  await db
    .update(tasks)
    .set({
      botId,
      conversationId: null,
      result: null,
      trouble: null,
      waitingFor: null,
      closeProposed: false,
    })
    .where(eq(tasks.id, id));
  announceTasksChanged();
}

export async function setWatchHook(id: string, hookTokenHash: string, at: Date): Promise<void> {
  await db.update(tasks).set({ hookTokenHash, hookMadeAt: at }).where(eq(tasks.id, id));
  announceTasksChanged();
}

export async function watchHookOf(id: string): Promise<{ exists: boolean; madeAt: Date | null }> {
  const row = await db.query.tasks.findFirst({
    where: eq(tasks.id, id),
    columns: { hookTokenHash: true, hookMadeAt: true },
  });
  return { exists: Boolean(row?.hookTokenHash), madeAt: row?.hookMadeAt ?? null };
}

export async function findTaskByHook(hookTokenHash: string): Promise<TaskRow | undefined> {
  const row = await db.query.tasks.findFirst({ where: eq(tasks.hookTokenHash, hookTokenHash) });
  return row ? toRow(row) : undefined;
}

const routineTroubleKey = (routineId: string) => `routine:${routineId}:trouble`;

export async function openRoutineTrouble(input: {
  routineId: string;
  routineName: string;
  botId: string;
  reason: string;
}): Promise<TaskRow> {
  const row = await createTask({
    title: `Schedule "${input.routineName}" went wrong`,
    description: `Your schedule "${input.routineName}" did not finish. Find out why, and fix it if you can.`,
    botId: input.botId,
    origin: "schedule",
    sourceKey: routineTroubleKey(input.routineId),
  });
  const [updated] = await db
    .update(tasks)
    .set({
      trouble: input.reason,
      status: row.status === "done" ? "todo" : row.status,
      completedAt: null,
      dismissedAt: null,
      dismissReason: null,
      result: null,
      closeProposed: false,
    })
    .where(eq(tasks.id, row.id))
    .returning();
  announceTasksChanged();
  return updated ? toRow(updated) : row;
}

export async function closeRoutineTrouble(
  routineId: string,
  now: Date,
  result: string,
): Promise<boolean> {
  const closed = await db
    .update(tasks)
    .set({
      status: "done",
      completedAt: now,
      trouble: null,
      result,
    })
    .where(and(eq(tasks.sourceKey, routineTroubleKey(routineId)), ne(tasks.status, "done")))
    .returning({ id: tasks.id });
  return announcedIf(closed.length > 0);
}

export async function findTaskByConversation(conversation: string): Promise<TaskRow | undefined> {
  const row = await db.query.tasks.findFirst({ where: eq(tasks.conversationId, conversation) });
  return row ? toRow(row) : undefined;
}

export async function findTask(id: string): Promise<TaskRow | undefined> {
  const row = await db.query.tasks.findFirst({ where: eq(tasks.id, id) });
  return row ? toRow(row) : undefined;
}

export async function createTask(input: NewTask): Promise<TaskRow> {
  const status = input.status ?? "todo";
  const [row] = await db
    .insert(tasks)
    .values({
      title: input.title,
      description: input.description ?? "",
      status,
      priority: input.priority ?? "medium",
      dueAt: input.dueAt ?? null,
      completedAt: status === "done" ? new Date() : null,
      ...(input.botId ? { botId: input.botId } : {}),
      ...(input.origin ? { origin: input.origin } : {}),
      ...(input.held ? { held: true } : {}),
      ...(input.rank !== undefined ? { rank: input.rank } : {}),
      ...(input.sourceKey ? { sourceKey: input.sourceKey } : {}),
    })
    .onConflictDoNothing(input.sourceKey ? { target: tasks.sourceKey } : undefined)
    .returning();
  if (row) {
    announceTasksChanged();
    return toRow(row);
  }
  if (input.sourceKey) {
    const existing = await db.query.tasks.findFirst({
      where: eq(tasks.sourceKey, input.sourceKey),
    });
    if (existing) return toRow(existing);
  }
  throw new Error("The task could not be created");
}

function completedAtOnMoveTo(status: TaskStatus) {
  if (status !== "done") return null;
  return sql<Date>`CASE WHEN ${tasks.status} = 'done' AND ${tasks.completedAt} IS NOT NULL THEN ${tasks.completedAt} ELSE ${Date.now()} END`;
}

export async function updateTask(id: string, patch: TaskPatch): Promise<TaskRow | undefined> {
  const changes = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
    ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt ?? null } : {}),
    ...(patch.status !== undefined
      ? { status: patch.status, completedAt: completedAtOnMoveTo(patch.status) }
      : {}),
    ...(patch.status !== undefined && patch.status !== "done" ? { closeProposed: false } : {}),
  };
  if (Object.keys(changes).length === 0) return findTask(id);
  const [row] = await db.update(tasks).set(changes).where(eq(tasks.id, id)).returning();
  if (!row) return undefined;
  announceTasksChanged();
  return toRow(row);
}

export async function removeTask(id: string): Promise<boolean> {
  const deleted = await db.delete(tasks).where(eq(tasks.id, id)).returning({ id: tasks.id });
  return announcedIf(deleted.length > 0);
}

export async function requireTask(id: string): Promise<TaskRow> {
  const row = await findTask(id);
  if (!row) throw Boom.notFound("Task not found");
  return row;
}
