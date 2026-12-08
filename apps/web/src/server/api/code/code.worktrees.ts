import { Boom } from "@groot/core/errors";
import { app } from "../../app-root";
import { checkpointRange } from "./code.checkpoints";
import { threadWorktree } from "./code.projects";
import { threadReview, type ThreadReview } from "./code.review";
import type { Workspace } from "./code.workspace";

export interface WorktreeRange {
  ws: Workspace;
  worktree: string;
  from: string;
  to?: string;
  viewable: boolean;
}

export interface WorktreeLender {
  prefix: string;
  range(id: string, scope: string): Promise<WorktreeRange>;
  githubComments(id: string): Promise<ThreadReview>;
  worktreesOf(projectId: string): Promise<string[]>;
}

export function lendWorktrees(lender: WorktreeLender): () => void {
  const lenders = app().worktreeLenders;
  lenders.add(lender);
  return () => lenders.delete(lender);
}

function lenderOf(id: string): { lender: WorktreeLender; id: string } | undefined {
  for (const lender of app().worktreeLenders) {
    if (id.startsWith(lender.prefix)) return { lender, id: id.slice(lender.prefix.length) };
  }
  return undefined;
}

export async function lentWorktrees(projectId: string): Promise<string[]> {
  const lists = await Promise.all(
    [...app().worktreeLenders].map((lender) => lender.worktreesOf(projectId)),
  );
  return lists.flat();
}

async function threadRange(threadId: string, scope: string): Promise<WorktreeRange> {
  if (scope === "review" || scope === "mine") {
    throw Boom.badRequest("Only a pull request review has this view.");
  }
  if (scope !== "base") {
    const { from, to, worktree, ws } = await checkpointRange(threadId, scope);
    return { ws, worktree, from: from.sha, to: to.sha, viewable: false };
  }
  const { project, worktree, ws } = await threadWorktree(threadId);
  return { ws, worktree, from: `merge-base:${project.baseBranch}`, viewable: true };
}

export function worktreeOf(id: string) {
  const lent = lenderOf(id);
  return {
    range(scope = "base"): Promise<WorktreeRange> {
      return lent ? lent.lender.range(lent.id, scope) : threadRange(id, scope);
    },
    async drafts(target: string | undefined): Promise<ThreadReview> {
      if (target === undefined) return threadReview(id);
      if (target !== "github") throw Boom.badRequest("Unknown comment target.");
      if (!lent) throw Boom.badRequest("Only a pull request review has GitHub comments.");
      return lent.lender.githubComments(lent.id);
    },
  };
}
