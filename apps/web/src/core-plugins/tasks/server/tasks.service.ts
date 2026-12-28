import { clip } from "@tiny-agents/std";
import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lt, ne } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { askSnoozes, botSelfStarts, db, tasks, transition } from "../../../server/db";
import {
  EXPIRED_REASON,
  SNOOZED_FOR_MS,
  SNOOZE_REASON,
  SUGGESTION_KEPT_MS,
  selfStartLimit,
  type SelfStartKind,
} from "../../../shared/checkin";
import { option } from "../../../server/api/options/options";
import type { TaskStatus } from "../../../shared/machines/task";
import type { TaskPriority } from "../contract";
import type { TaskOrigin } from "../../../shared/task-state";
import { announcePluginChange, onPluginChange } from "../../../server/api/plugin-events";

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
  seenAt: Date | null;
  stoppedAt: Date | null;
}

export type DelegatedTask = TaskRow & { botId: string; conversationId: string };

export interface NewTask {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueAt?: Date | null;
  sourceKey?: string;
  botId?: string;
  origin?: TaskOrigin;
}

export type TaskPatch = Partial<
  Pick<NewTask, "title" | "description" | "priority" | "dueAt" | "status">
>;

type DbTask = typeof tasks.$inferSelect;

const DISMISSED_KEPT = 30;
const TITLE_CHARS = 120;
export const DESCRIPTION_CHARS = 2_000;

export function taskTitle(text: string): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return clip(line, TITLE_CHARS);
}

export function onTasksChanged(listener: () => void): () => void {
  return onPluginChange((change) => {
    if (change.type === "tasks.changed") listener();
  });
}

export function announceTasksChanged(): void {
  announcePluginChange({ type: "tasks.changed" });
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
    seenAt: row.seenAt,
    stoppedAt: row.stoppedAt,
  };
}

export async function listTasks(
  filter: { status?: TaskStatus; botId?: string } = {},
): Promise<TaskRow[]> {
  const rows = await db
    .select()
    .from(tasks)
    .where(
      and(
        isNull(tasks.dismissedAt),
        filter.status ? eq(tasks.status, filter.status) : undefined,
        filter.botId ? eq(tasks.botId, filter.botId) : undefined,
      ),
    )
    .orderBy(asc(tasks.dueAt), desc(tasks.createdAt));
  return rows.map(toRow);
}

export interface Dismissed {
  title: string;
  reason: string | null;
}

export async function dismissedSuggestions(botId: string): Promise<Dismissed[]> {
  return db
    .select({ title: tasks.title, reason: tasks.dismissReason })
    .from(tasks)
    .where(and(eq(tasks.botId, botId), isNotNull(tasks.dismissedAt)))
    .orderBy(desc(tasks.dismissedAt))
    .limit(DISMISSED_KEPT);
}

export async function suggestionsSince(since: Date): Promise<number> {
  return db.$count(tasks, and(eq(tasks.origin, "suggestion"), gte(tasks.createdAt, since)));
}

export async function expireSuggestions(now: Date): Promise<number> {
  const expired = await db
    .update(tasks)
    .set({ dismissedAt: now, dismissReason: EXPIRED_REASON })
    .where(
      and(
        eq(tasks.origin, "suggestion"),
        isNull(tasks.conversationId),
        isNull(tasks.dismissedAt),
        ne(tasks.status, "done"),
        lt(tasks.createdAt, new Date(now.getTime() - SUGGESTION_KEPT_MS)),
      ),
    )
    .returning({ id: tasks.id });
  announcedIf(expired.length > 0);
  return expired.length;
}

export async function offerSnoozedAgain(now: Date): Promise<number> {
  const back = await db
    .update(tasks)
    .set({ dismissedAt: null, dismissReason: null, createdAt: now })
    .where(
      and(
        eq(tasks.dismissReason, SNOOZE_REASON),
        isNull(tasks.conversationId),
        lt(tasks.dismissedAt, new Date(now.getTime() - SNOOZED_FOR_MS)),
      ),
    )
    .returning({ id: tasks.id });
  announcedIf(back.length > 0);
  return back.length;
}

export async function mayStartItself(since: Date): Promise<boolean> {
  const limit = selfStartLimit(option("selfStartsPerDay"));
  return (await db.$count(botSelfStarts, gte(botSelfStarts.createdAt, since))) < limit;
}

export async function recordSelfStart(botId: string, kind: SelfStartKind, at: Date): Promise<void> {
  await db.insert(botSelfStarts).values({ botId, kind, createdAt: at });
}

export async function dismissTask(
  id: string,
  reason: string | null,
  now: Date = new Date(),
): Promise<boolean> {
  const dismissed = await db
    .update(tasks)
    .set({ dismissedAt: now, dismissReason: reason })
    .where(and(eq(tasks.id, id), isNull(tasks.conversationId), isNotNull(tasks.botId)))
    .returning({ id: tasks.id });
  return announcedIf(dismissed.length > 0);
}

export interface TaskWork {
  conversationId?: string | null;
  followedUpAt?: Date;
  result?: string | null;
  trouble?: string | null;
  waitingFor?: string | null;
  closeProposed?: boolean;
  seenAt?: Date | null;
  stoppedAt?: Date | null;
}

export async function recordTaskWork(id: string, work: TaskWork): Promise<void> {
  const asked = work.trouble ? { updatedAt: new Date() } : {};
  await db
    .update(tasks)
    .set({ ...work, ...asked })
    .where(eq(tasks.id, id));
  announceTasksChanged();
}

export async function markTaskSeen(id: string, now: Date): Promise<TaskRow | undefined> {
  const row = await db.update(tasks).set({ seenAt: now }).where(eq(tasks.id, id)).returning().get();
  if (!row) return undefined;
  announceTasksChanged();
  return toRow(row);
}

const CLOSE_AFTER_SEEN_MS = 15 * 60 * 1000;

export async function closeSeenProposals(now: Date, busy: ReadonlySet<string>): Promise<number> {
  const due = await db
    .select({ id: tasks.id, conversationId: tasks.conversationId })
    .from(tasks)
    .where(
      and(
        eq(tasks.closeProposed, true),
        ne(tasks.status, "done"),
        isNull(tasks.trouble),
        isNull(tasks.stoppedAt),
        isNotNull(tasks.result),
        lt(tasks.seenAt, new Date(now.getTime() - CLOSE_AFTER_SEEN_MS)),
      ),
    );
  let closed = 0;
  for (const row of due) {
    if (row.conversationId !== null && busy.has(row.conversationId)) continue;
    if (transition(db, tasks, "done", eq(tasks.id, row.id), { completedAt: now })) closed += 1;
  }
  return announcedIf(closed > 0) ? closed : 0;
}

export async function snoozeAsk(key: string, until: Date | null): Promise<void> {
  if (until === null) await db.delete(askSnoozes).where(eq(askSnoozes.key, key));
  else {
    await db
      .insert(askSnoozes)
      .values({ key, until })
      .onConflictDoUpdate({ target: askSnoozes.key, set: { until } });
  }
  announceTasksChanged();
}

export async function activeSnoozes(now: Date): Promise<Map<string, Date>> {
  await db.delete(askSnoozes).where(lt(askSnoozes.until, now));
  const rows = await db.select().from(askSnoozes).where(gt(askSnoozes.until, now));
  return new Map(rows.map((row) => [row.key, row.until]));
}

export async function reopenTask(id: string, options: { start?: boolean } = {}): Promise<void> {
  db.transaction((tx) => {
    const task = eq(tasks.id, id);
    tx.update(tasks)
      .set({
        completedAt: null,
        trouble: null,
        waitingFor: null,
        closeProposed: false,
        stoppedAt: null,
      })
      .where(task)
      .run();
    transition(
      tx,
      tasks,
      "in_progress",
      options.start ? task : and(task, eq(tasks.status, "done")),
    );
  });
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
      stoppedAt: null,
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
  const updated = db.transaction((tx) => {
    transition(tx, tasks, "todo", and(eq(tasks.id, row.id), eq(tasks.status, "done")));
    return tx
      .update(tasks)
      .set({
        trouble: input.reason,
        updatedAt: new Date(),
        completedAt: null,
        dismissedAt: null,
        dismissReason: null,
        result: null,
        closeProposed: false,
      })
      .where(eq(tasks.id, row.id))
      .returning()
      .get();
  });
  announceTasksChanged();
  return updated ? toRow(updated) : row;
}

export async function closeRoutineTrouble(
  routineId: string,
  now: Date,
  result: string,
): Promise<boolean> {
  return announcedIf(
    transition(db, tasks, "done", eq(tasks.sourceKey, routineTroubleKey(routineId)), {
      completedAt: now,
      trouble: null,
      result,
    }),
  );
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

export async function updateTask(id: string, patch: TaskPatch): Promise<TaskRow | undefined> {
  const { status } = patch;
  const facts = {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
    ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt ?? null } : {}),
    ...(status !== undefined && status !== "done"
      ? { completedAt: null, closeProposed: false }
      : {}),
  };
  if (status === undefined && Object.keys(facts).length === 0) return findTask(id);
  const now = new Date();
  const row = db.transaction((tx) => {
    if (status) {
      transition(
        tx,
        tasks,
        status,
        eq(tasks.id, id),
        status === "done" ? { completedAt: now } : {},
      );
    }
    return tx
      .update(tasks)
      .set({ ...facts, updatedAt: now })
      .where(eq(tasks.id, id))
      .returning()
      .get();
  });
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

export async function requireDelegated(id: string): Promise<DelegatedTask> {
  const row = await requireTask(id);
  if (row.botId === null || row.conversationId === null) {
    throw Boom.conflict("This task has no bot working on it");
  }
  return { ...row, botId: row.botId, conversationId: row.conversationId };
}
