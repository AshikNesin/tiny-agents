import { Boom } from "@groot/core/errors";
import { app } from "../../app-root";
import { checkpointRange } from "./code.checkpoints";
import type { CodeProjectRow } from "../../db";
import { requireProjectThread, threadWorktree } from "./code.projects";
import { codeGitHub } from "./code.github";
import { codeHub } from "./code.hub";
import { threadReview, type ThreadReview } from "./code.review";
import { saying, WorkspaceError, type Workspace } from "./code.workspace";

export interface WorktreeRange {
  ws: Workspace;
  worktree: string;
  from: string;
  to?: string;
  viewable: boolean;
  writable: boolean;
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

export const workerViewPath = (project: CodeProjectRow, threadId: string) =>
  `${project.checkoutPath.replace(/\/checkout$/, "")}/workers/${threadId}`;

export async function threadView(
  threadId: string,
): Promise<{ project: CodeProjectRow; worktree: string; ws: Workspace; writable: boolean }> {
  const { thread, project } = await requireProjectThread(threadId);
  const worker = codeHub()?.instance(thread.instanceId);
  if (thread.worktree || !thread.branch || !worker?.remote) {
    const { worktree, ws } = await threadWorktree(threadId);
    return { project, worktree, ws, writable: true };
  }
  const branch = thread.branch;
  const ws = await codeGitHub().workspace(project);
  const views = app().workerViews;
  let made = views.get(threadId);
  if (!made) {
    made = checkOutWorkerBranch(ws, project, threadId, branch, worker.label).finally(() =>
      views.delete(threadId),
    );
    views.set(threadId, made);
  }
  return { project, worktree: await made, ws, writable: false };
}

async function checkOutWorkerBranch(
  ws: Workspace,
  project: CodeProjectRow,
  threadId: string,
  branch: string,
  worker: string,
): Promise<string> {
  const head = await ws
    .fetchBranch(project.checkoutPath, branch, project.baseBranch)
    .catch((error: unknown) => {
      if (error instanceof WorkspaceError && error.code === "missing") {
        throw Boom.notFound(
          `${worker} has not pushed ${branch} to GitHub yet, so there are no changes to show.`,
        );
      }
      return saying(error);
    });
  const path = workerViewPath(project, threadId);
  await ws.pullWorktree(project.checkoutPath, path, head).catch(saying);
  return path;
}

async function threadRange(threadId: string, scope: string): Promise<WorktreeRange> {
  if (scope === "review" || scope === "mine") {
    throw Boom.badRequest("Only a pull request review has this view.");
  }
  if (scope !== "base") {
    const { from, to, worktree, ws } = await checkpointRange(threadId, scope);
    return { ws, worktree, from: from.sha, to: to.sha, viewable: false, writable: true };
  }
  const { project, worktree, ws, writable } = await threadView(threadId);
  return { ws, worktree, from: `merge-base:${project.baseBranch}`, viewable: true, writable };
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
