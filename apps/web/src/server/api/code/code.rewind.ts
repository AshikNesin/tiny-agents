import { parseJson, record } from "@tiny-agents/std";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { createId } from "@groot/core/utils/id.utils";
import { codeCheckpoints, codeThreads, db } from "../../db";
import { takeCheckpoint } from "./code.checkpoints";
import type { CodeHub, SendLock } from "./code.hub";
import { threadWorktree } from "./code.projects";
import { abandonTurn, sendLocked, withSendLock } from "./code.turns";
import { runsOf } from "./code.runs";

function parsed(data: string): Record<string, unknown> {
  return record(parseJson("A code thread's stored data", data, z.unknown())) ?? {};
}

export interface RewindInput {
  at: string;
  turn: number;
  turns: number;
  text: string;
}

export interface RewindResult {
  filesRestored: boolean;
  replaced: string;
}

async function checkpointBefore(threadId: string, input: RewindInput) {
  const runs = await runsOf(threadId);
  if (runs.length !== input.turns) return undefined;
  const seq = runs[input.turn]?.checkpointSeq;
  if (seq === null || seq === undefined) return undefined;
  const [checkpoint] = await db
    .select()
    .from(codeCheckpoints)
    .where(and(eq(codeCheckpoints.threadId, threadId), eq(codeCheckpoints.seq, seq)));
  return checkpoint;
}

export function rewindThread(
  hub: CodeHub,
  threadId: string,
  input: RewindInput,
): Promise<RewindResult> {
  return withSendLock(threadId, (_target, lock) => rewindNow(lock, hub, threadId, input));
}

async function rewindNow(
  lock: SendLock,
  hub: CodeHub,
  threadId: string,
  input: RewindInput,
): Promise<RewindResult> {
  const target = hub.resolve(threadId);
  if (!target) throw Boom.notFound("No agent serves this thread");
  const { instance, nativeId } = target;
  const forkBefore = instance.forkBefore?.bind(instance);
  if (!instance.capabilities().threads.rewind || !forkBefore) {
    throw Boom.badRequest(`${instance.label} cannot go back to an earlier turn.`);
  }
  if ((await instance.outcome(nativeId)).working) {
    throw Boom.conflict("Stop the agent before editing an earlier turn.");
  }
  const { thread, worktree, branch, ws } = await threadWorktree(threadId);
  const checkpoint = await checkpointBefore(threadId, input);
  if (checkpoint) {
    await takeCheckpoint(lock, ws, { id: threadId, branch, worktree }, "before_revert");
    await ws.restore(worktree, checkpoint.sha);
  }
  const forked = await forkBefore(nativeId, input.at);
  const replaced = createId();
  db.transaction((tx) => {
    const ofFork = and(
      eq(codeThreads.instanceId, instance.id),
      eq(codeThreads.nativeId, forked.nativeId),
    );
    const indexed = tx.select().from(codeThreads).where(ofFork).get();
    if (indexed) tx.delete(codeThreads).where(ofFork).run();
    tx.update(codeThreads)
      .set({ nativeId: `${nativeId}.replaced.${replaced}` })
      .where(eq(codeThreads.id, threadId))
      .run();
    tx.insert(codeThreads)
      .values({
        id: replaced,
        instanceId: instance.id,
        nativeId,
        projectId: thread.projectId,
        title: `${thread.title} (before the edit)`,
        cwd: thread.cwd,
        model: thread.model,
        effort: thread.effort,
        permissionMode: thread.permissionMode,
        archived: true,
        followed: true,
        data: JSON.stringify({ ...parsed(thread.data), replacedBy: threadId }),
      })
      .run();
    tx.update(codeThreads)
      .set({
        nativeId: forked.nativeId,
        attention: null,
        updatedAt: new Date(),
        ...(indexed
          ? {
              model: indexed.model,
              effort: indexed.effort,
              permissionMode: indexed.permissionMode,
              data: indexed.data,
            }
          : {}),
      })
      .where(eq(codeThreads.id, threadId))
      .run();
  });
  if (instance.capabilities().threads.archive) await instance.archive?.(nativeId, true);
  await sendLocked(
    lock,
    { id: threadId, instance, nativeId: forked.nativeId },
    { message: input.text },
    { trigger: "owner" },
  );
  await hub.refresh(instance.id);
  return { filesRestored: Boolean(checkpoint), replaced };
}

export function undoRewind(hub: CodeHub, threadId: string, replaced: string): Promise<void> {
  return withSendLock(threadId, () => undoRewindNow(hub, threadId, replaced));
}

async function undoRewindNow(hub: CodeHub, threadId: string, replaced: string): Promise<void> {
  const [kept] = await db.select().from(codeThreads).where(eq(codeThreads.id, replaced));
  const target = hub.resolve(threadId);
  if (!kept || !target || parsed(kept.data).replacedBy !== threadId) {
    throw Boom.notFound("That edit can no longer be undone.");
  }
  const { instance } = target;
  await abandonTurn(target);
  const { worktree, ws } = await threadWorktree(threadId);
  const [before] = await db
    .select()
    .from(codeCheckpoints)
    .where(and(eq(codeCheckpoints.threadId, threadId), eq(codeCheckpoints.reason, "before_revert")))
    .orderBy(desc(codeCheckpoints.seq))
    .limit(1);
  if (before) await ws.restore(worktree, before.sha);
  const { replacedBy: _gone, ...data } = parsed(kept.data);
  db.transaction((tx) => {
    tx.delete(codeThreads).where(eq(codeThreads.id, replaced)).run();
    tx.update(codeThreads)
      .set({
        nativeId: kept.nativeId,
        model: kept.model,
        effort: kept.effort,
        permissionMode: kept.permissionMode,
        data: JSON.stringify(data),
        updatedAt: new Date(),
      })
      .where(eq(codeThreads.id, threadId))
      .run();
  });
  if (instance.capabilities().threads.archive) await instance.archive?.(kept.nativeId, false);
  await hub.refresh(instance.id);
}
