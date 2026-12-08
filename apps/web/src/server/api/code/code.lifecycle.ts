import { capabilityMissing } from "@tiny-agents/code/server";
import { eq } from "drizzle-orm";
import { codeCheckpoints, codeReviewDrafts, codeReviewViewed, codeThreads, db } from "../../db";
import { forgetThreadPulls } from "../pulls/pulls.service";
import { moveLoop, openPullOf } from "../pulls/pulls.store";
import { codeHub } from "./code.hub";
import { onProjectThreadArchived, onProjectThreadDeleted } from "./code.projects";
import { threadKey } from "./code.threads";

export const THREAD_ROWS_DELETED_WITH_IT = [codeCheckpoints, codeReviewDrafts, codeReviewViewed];

export const THREAD_ROWS_THAT_OUTLIVE_IT = ["code_reviews", "code_handoffs"];

export async function archiveCodeThread(threadId: string, archived: boolean): Promise<string[]> {
  const target = codeHub()?.resolve(threadId);
  const canArchive = target?.instance.archive && target.instance.capabilities().threads.archive;
  const moved = canArchive
    ? (await target.instance.archive!(target.nativeId, archived)).moved.map((child) =>
        threadKey(target.instance.id, child),
      )
    : [];
  for (const id of new Set([threadId, ...moved])) {
    await db.update(codeThreads).set({ archived }).where(eq(codeThreads.id, id));
    const open = archived ? await openPullOf(id) : undefined;
    if (open)
      await moveLoop(open.id, "off", { reason: "The thread was archived.", autofix: false });
    await onProjectThreadArchived(id, archived);
  }
  if (target) void codeHub()?.refresh(target.instance.id);
  return moved;
}

export async function renameCodeThread(threadId: string, title: string): Promise<void> {
  const target = codeHub()?.resolve(threadId);
  if (!target?.instance.rename) throw capabilityMissing("rename threads");
  await target.instance.rename(target.nativeId, title);
  await db.update(codeThreads).set({ title }).where(eq(codeThreads.id, target.id));
  void codeHub()?.refresh(target.instance.id);
}

export async function deleteCodeThread(threadId: string): Promise<void> {
  const target = codeHub()?.resolve(threadId);
  if (!target?.instance.remove) throw capabilityMissing("delete threads");
  await target.instance.remove(target.nativeId);
  await onProjectThreadDeleted(threadId);
  await forgetThreadPulls(threadId);
  for (const table of THREAD_ROWS_DELETED_WITH_IT) {
    await db.delete(table).where(eq(table.threadId, threadId));
  }
  await db.delete(codeThreads).where(eq(codeThreads.id, threadId));
  void codeHub()?.refresh(target.instance.id);
}
