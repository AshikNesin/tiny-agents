import { parseJson } from "@tiny-agents/std";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import type { IndexedThread, ThreadIndex } from "@tiny-agents/code/server";
import { codeThreads, db, type CodeThreadRow } from "../../db";
import { branchTitle, isProjectHeaderTitle } from "../../../shared/code-messages";
import { ensureThread } from "./code.threads";

function parseData(raw: string): Record<string, unknown> {
  try {
    return parseJson("A code thread's stored data", raw, z.record(z.string(), z.unknown()));
  } catch {
    return {};
  }
}

function toIndexed(row: CodeThreadRow): IndexedThread {
  return {
    instanceId: row.instanceId,
    nativeId: row.nativeId,
    title: (isProjectHeaderTitle(row.title) && branchTitle(row.branch)) || row.title,
    cwd: row.cwd,
    parentNativeId: row.parentNativeId,
    model: row.model,
    effort: row.effort,
    permissionMode: row.permissionMode,
    archived: row.archived,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    data: parseData(row.data),
  };
}

const native = (instanceId: string, nativeId: string) =>
  and(eq(codeThreads.instanceId, instanceId), eq(codeThreads.nativeId, nativeId));

export const threadIndex: ThreadIndex = {
  async list(instanceId) {
    const rows = await db
      .select()
      .from(codeThreads)
      .where(eq(codeThreads.instanceId, instanceId))
      .orderBy(desc(codeThreads.updatedAt));
    return rows.map(toIndexed);
  },
  async get(instanceId, nativeId) {
    const [row] = await db.select().from(codeThreads).where(native(instanceId, nativeId));
    return row ? toIndexed(row) : undefined;
  },
  async upsert(input) {
    const set: Partial<typeof codeThreads.$inferInsert> = {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
      ...(input.parentNativeId !== undefined ? { parentNativeId: input.parentNativeId } : {}),
      ...(input.model !== undefined ? { model: input.model } : {}),
      ...(input.effort !== undefined ? { effort: input.effort } : {}),
      ...(input.permissionMode !== undefined ? { permissionMode: input.permissionMode } : {}),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
      ...(input.data !== undefined ? { data: JSON.stringify(input.data) } : {}),
      updatedAt: input.updatedAt ?? new Date(),
    };
    await ensureThread(input.instanceId, input.nativeId, {
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      ...set,
    });
    const [row] = await db
      .select()
      .from(codeThreads)
      .where(native(input.instanceId, input.nativeId));
    return toIndexed(row!);
  },
  async remove(instanceId, nativeId) {
    await db.delete(codeThreads).where(native(instanceId, nativeId));
  },
};

export async function follow(instanceId: string, nativeId: string): Promise<string> {
  return ensureThread(instanceId, nativeId, { followed: true });
}

export async function markSeen(threadId: string, cursor: number): Promise<void> {
  await db
    .update(codeThreads)
    .set({ followed: true, seenCursor: sql`max(${codeThreads.seenCursor}, ${cursor})` })
    .where(eq(codeThreads.id, threadId));
}

export async function isFollowed(threadId: string): Promise<boolean> {
  const [row] = await db
    .select({ followed: codeThreads.followed })
    .from(codeThreads)
    .where(eq(codeThreads.id, threadId));
  return Boolean(row?.followed);
}
