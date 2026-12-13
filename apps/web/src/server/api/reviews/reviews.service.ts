import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import {
  repoSlug,
  type PullSnapshot,
  type RepoRef,
  type ReviewCommentInput,
} from "@tiny-agents/github";
import type { Hunk } from "@tiny-agents/git";
import {
  codeProjects,
  codePullRequests,
  codeReviews,
  codeThreads,
  db,
  type CodeProjectRow,
  type CodeReviewRow,
  codeFindings,
} from "../../db";
import type { ReviewDraft, ReviewTerminal } from "../../../shared/api/code";
import type {
  PullReviewView,
  PullThreadsView,
  PushedReview,
  ReviewVerdict,
  SuggestedChanges,
} from "../../../shared/api/reviews";
import { terminalIn } from "../terminal/terminal.open";
import { reviewCard } from "../../../shared/code-messages";
import { codeGitHub } from "../code/code.github";
import { codeHub, type CodeHub, type ThreadChange } from "../code/code.hub";
import { archiveCodeThread } from "../code/code.lifecycle";
import { app } from "../../app-root";
import { projectModel, repoOf } from "../code/code.projects";
import { threadReview, type DraftInput } from "../code/code.review";
import { sendTurn, startTurnIn } from "../code/code.turns";
import type { RunTrigger } from "../code/code.runs";
import { saying, type Workspace } from "../code/code.workspace";
import type { WorktreeLender } from "../code/code.worktrees";

const KEY_PREFIX = "review:";

const reviewKey = (id: string) => `${KEY_PREFIX}${id}`;

const REVIEW_RUN: RunTrigger = { trigger: "workflow", workflow: "review_pr" };

function parsePullRef(input: string): { repo: RepoRef; number: number } | undefined {
  const match =
    /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})(?:#|\/pulls?\/)(\d{1,9})(?:[/?#].*)?$/.exec(
      input.trim(),
    );
  if (!match || match[2] === "." || match[2] === "..") return undefined;
  const number = Number(match[3]);
  return number > 0 ? { repo: { owner: match[1]!, name: match[2]! }, number } : undefined;
}

export const reviewPath = (project: CodeProjectRow, number: number) =>
  `${project.checkoutPath.replace(/\/checkout$/, "")}/reviews/pr-${number}`;

function viewerUnknown(error: unknown): never {
  throw Boom.upstreamFailed(
    `GitHub did not say who you are: ${error instanceof Error ? error.message : String(error)}`,
  );
}

function lastReviewed(pr: PullSnapshot, login: string): string | null {
  const mine = pr.reviews
    .filter((r) => r.commit && r.author.login.toLowerCase() === login.toLowerCase())
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
  return mine.at(-1)?.commit ?? null;
}

async function codingThreadOf(projectId: string, number: number): Promise<string | null> {
  const pull = await db.query.codePullRequests.findFirst({
    where: and(eq(codePullRequests.projectId, projectId), eq(codePullRequests.number, number)),
    orderBy: desc(codePullRequests.createdAt),
  });
  return pull?.threadId ?? null;
}

function assistantInstance(project: CodeProjectRow) {
  const hub = codeHub();
  if (!hub) return undefined;
  return (
    (project.defaultInstanceId ? hub.instance(project.defaultInstanceId) : undefined) ??
    hub.instances()[0]
  );
}

async function threadWorktreeAt(
  project: CodeProjectRow,
  pr: PullSnapshot,
  head: string,
  ws: Workspace,
): Promise<string | undefined> {
  if (pr.fromFork) return undefined;
  const threadId = await codingThreadOf(project.id, pr.number);
  if (!threadId) return undefined;
  const thread = await db.query.codeThreads.findFirst({ where: eq(codeThreads.id, threadId) });
  if (!thread?.worktree || thread.branch !== pr.headRef) return undefined;
  if (!(await ws.exists(thread.worktree))) return undefined;
  const at = await ws.headSha(thread.worktree).catch((error: unknown) => {
    logger.warn({ error, threadId }, "Code: could not read the coding thread's head for a review");
    return undefined;
  });
  return at === head ? thread.worktree : undefined;
}

async function worktreeThreadOf(row: CodeReviewRow, project: CodeProjectRow) {
  if (!row.worktree || row.worktree === reviewPath(project, row.number)) return null;
  const thread = await db.query.codeThreads.findFirst({
    where: eq(codeThreads.worktree, row.worktree),
  });
  return thread?.id ?? null;
}

async function reviewView(row: CodeReviewRow, project: CodeProjectRow): Promise<PullReviewView> {
  return {
    id: row.id,
    key: reviewKey(row.id),
    projectId: project.id,
    repo: repoSlug(repoOf(project)),
    number: row.number,
    url: row.url,
    title: row.title,
    author: row.author,
    headRef: row.headRef,
    baseRef: row.baseRef,
    headSha: row.headSha,
    fromFork: row.fromFork,
    mine: row.mine,
    reviewedSha: row.reviewedSha,
    threadId: row.threadId,
    codingThreadId: await codingThreadOf(project.id, row.number),
    worktreeThreadId: await worktreeThreadOf(row, project),
    assistant: (() => {
      const instance = assistantInstance(project);
      return instance
        ? { instanceId: instance.id, model: projectModel(project, instance.id) ?? null }
        : null;
    })(),
    archived: row.archivedAt !== null,
    updatedAt: row.updatedAt.toISOString(),
    brief: row.brief,
    reviewing: row.reviewingSince !== null,
    findings: (
      await db
        .select()
        .from(codeFindings)
        .where(eq(codeFindings.reviewId, row.id))
        .orderBy(asc(codeFindings.createdAt))
    ).map(({ id, severity, title, body, path, line, state }) => ({
      id,
      severity,
      title,
      body,
      path,
      line,
      state,
    })),
  };
}

async function projectFor(repo: RepoRef): Promise<CodeProjectRow> {
  const project = await db.query.codeProjects.findFirst({
    where: and(eq(codeProjects.repoOwner, repo.owner), eq(codeProjects.repoName, repo.name)),
  });
  if (!project) {
    throw Boom.notFound(
      `${repoSlug(repo)} is not a project yet. Add it in Code settings → Projects first.`,
    );
  }
  return project;
}

export async function openReview(input: string): Promise<PullReviewView> {
  const { row, project } = await checkOutPull(input);
  return reviewView(row, project);
}

async function checkOutPull(
  input: string,
): Promise<{ row: CodeReviewRow; project: CodeProjectRow }> {
  const ref = parsePullRef(input);
  if (!ref) throw Boom.badRequest("Give a pull request as its GitHub URL or owner/name#123.");
  const project = await projectFor(ref.repo);
  const services = codeGitHub();
  const github = await services.client(project);
  let pr: PullSnapshot;
  try {
    pr = await github.snapshot(ref.repo, ref.number);
  } catch (error) {
    throw Boom.badRequest(
      `Cannot read ${repoSlug(ref.repo)}#${ref.number} on GitHub: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const [viewer, ws] = await Promise.all([
    github.viewer().catch(viewerUnknown),
    services.workspace(project),
  ]);
  const own = reviewPath(project, pr.number);
  const head = await ws.fetchPull(project.checkoutPath, pr.number, pr.baseRef);
  const [shared, existing] = await Promise.all([
    threadWorktreeAt(project, pr, head, ws),
    db.query.codeReviews.findFirst({
      where: and(eq(codeReviews.projectId, project.id), eq(codeReviews.number, pr.number)),
    }),
  ]);
  const hadOwn = existing?.worktree === own && (await ws.exists(own));
  const ownDirty = hadOwn && (await ws.uncommitted(own)).length > 0;
  let path = own;
  let headSha: string;
  if (shared && !ownDirty) {
    if (hadOwn) await ws.removeWorktree(project.checkoutPath, own);
    path = shared;
    headSha = head;
  } else {
    headSha = await ws.pullWorktree(project.checkoutPath, own, head);
  }
  const values = {
    url: pr.url,
    title: pr.title,
    author: pr.author ?? "",
    headRef: pr.headRef,
    baseRef: pr.baseRef,
    headSha,
    fromFork: pr.fromFork,
    mine: !!pr.author && viewer.login.toLowerCase() === pr.author.toLowerCase(),
    reviewedSha: lastReviewed(pr, viewer.login),
    worktree: path,
    archivedAt: null,
    updatedAt: new Date(),
  };
  const [row] = await db
    .insert(codeReviews)
    .values({ projectId: project.id, number: pr.number, ...values })
    .onConflictDoUpdate({ target: [codeReviews.projectId, codeReviews.number], set: values })
    .returning();
  return { row: row!, project };
}

export async function listReviews(): Promise<PullReviewView[]> {
  const rows = await db
    .select({ review: codeReviews, project: codeProjects })
    .from(codeReviews)
    .innerJoin(codeProjects, eq(codeProjects.id, codeReviews.projectId))
    .where(isNull(codeReviews.archivedAt))
    .orderBy(desc(codeReviews.updatedAt));
  return Promise.all(rows.map((r) => reviewView(r.review, r.project)));
}

async function findReview(id: string): Promise<{ row: CodeReviewRow; project: CodeProjectRow }> {
  const row = await db.query.codeReviews.findFirst({ where: eq(codeReviews.id, id) });
  if (!row) throw Boom.notFound("No such review");
  const project = await db.query.codeProjects.findFirst({
    where: eq(codeProjects.id, row.projectId),
  });
  if (!project) throw Boom.notFound("No such review");
  return { row, project };
}

export async function getReview(id: string): Promise<PullReviewView> {
  const { row, project } = await findReview(id);
  return reviewView(row, project);
}

async function checkedOut(row: CodeReviewRow): Promise<CodeReviewRow & { worktree: string }> {
  if (row.worktree) return { ...row, worktree: row.worktree };
  if (row.archivedAt) throw Boom.notFound("This review is archived. Open the PR again.");
  const checkouts = app().reviewCheckouts;
  let pending = checkouts.get(row.id);
  if (!pending) {
    pending = checkOutPull(row.url)
      .then((fresh) => fresh.row)
      .finally(() => checkouts.delete(row.id));
    checkouts.set(row.id, pending);
  }
  const fresh = await pending;
  if (!fresh.worktree) throw Boom.notFound("This review is archived. Open the PR again.");
  return { ...fresh, worktree: fresh.worktree };
}

async function reviewWorktree(id: string) {
  const found = await findReview(id);
  const row = await checkedOut(found.row);
  const { project } = found;
  return { row, project, worktree: row.worktree, ws: await codeGitHub().workspace(project) };
}

export const reviewLender: WorktreeLender = {
  prefix: KEY_PREFIX,
  async range(id, scope) {
    const review = await reviewWorktree(id);
    const at = { ws: review.ws, worktree: review.worktree, viewable: true, writable: true };
    if (scope === "base") return { ...at, from: `merge-base:${review.row.baseRef}` };
    if (scope === "mine") return { ...at, from: review.row.headSha };
    if (scope !== "review") throw Boom.badRequest("A pull request review has no such scope.");
    if (!review.row.reviewedSha) {
      throw Boom.badRequest("You have not reviewed this pull request yet.");
    }
    return { ...at, from: review.row.reviewedSha };
  },
  githubComments: (id) => reviewComments(id),
  async worktreesOf(projectId) {
    const rows = await db
      .select({ worktree: codeReviews.worktree })
      .from(codeReviews)
      .where(eq(codeReviews.projectId, projectId));
    return rows.map((row) => row.worktree).filter((path): path is string => !!path);
  },
};

async function releaseThreadWorktree({ kind, threadId }: ThreadChange): Promise<void> {
  if (kind === "owner_input") return;
  const thread = await db.query.codeThreads.findFirst({ where: eq(codeThreads.id, threadId) });
  if (!thread?.worktree) return;
  await db
    .update(codeReviews)
    .set({ worktree: null, updatedAt: new Date() })
    .where(eq(codeReviews.worktree, thread.worktree));
}

export function readThreadChanges(hub: CodeHub): () => void {
  return hub.onThreadChange(releaseThreadWorktree);
}

export async function askReview(
  id: string,
  question: string,
  model?: string,
): Promise<{ threadId: string }> {
  const hub = codeHub();
  if (!hub) throw Boom.notFound("No coding agent is connected.");
  return hub.serial(reviewKey(id), async () => {
    const found = await findReview(id);
    const row = await checkedOut(found.row);
    const { project } = found;
    const { worktree } = row;
    const known = row.threadId ? hub.resolve(row.threadId) : undefined;
    const { result } = await threadReview(reviewKey(id)).send(async (comments) => {
      const message = comments ? `${comments}\n\n---\n\n${question}` : question;
      if (!known) return startAssistant(row, project, worktree, message, model);
      await sendTurn(row.threadId!, { message }, REVIEW_RUN);
      return row.threadId!;
    });
    return { threadId: result };
  });
}

async function startAssistant(
  row: CodeReviewRow,
  project: CodeProjectRow,
  worktree: string,
  message: string,
  model: string | undefined,
): Promise<string> {
  const instance = assistantInstance(project);
  if (!instance) throw Boom.notFound("No coding agent is connected.");
  const ws = await codeGitHub().workspace(project);
  const files = await ws.files(worktree, `merge-base:${row.baseRef}`);
  const card = reviewCard({
    repo: repoSlug(repoOf(project)),
    number: row.number,
    title: row.title,
    author: row.author,
    headRef: row.headRef,
    baseRef: row.baseRef,
    headSha: row.headSha,
    body: await pullBody(project, row.number),
    files,
  });
  const caps = instance.capabilities();
  const permissionMode = caps.settings.permissionModes.includes("bypassPermissions")
    ? ("bypassPermissions" as const)
    : caps.settings.permissionModes.includes("default")
      ? ("default" as const)
      : undefined;
  const threadId = await startTurnIn(
    instance,
    {
      cwd: worktree,
      message: `${card}\n\n${message}`,
      model: model ?? projectModel(project, instance.id),
      ...(permissionMode ? { permissionMode } : {}),
    },
    `Review #${row.number}: ${row.title}`.slice(0, 80),
    REVIEW_RUN,
  );
  await db
    .update(codeReviews)
    .set({ threadId, updatedAt: new Date() })
    .where(eq(codeReviews.id, row.id));
  return threadId;
}

async function pullBody(project: CodeProjectRow, number: number): Promise<string> {
  try {
    const github = await codeGitHub().client(project);
    return (await github.snapshot(repoOf(project), number)).body;
  } catch (error) {
    logger.warn({ error, number }, "Code: could not read the PR description for the review");
    return "";
  }
}

export async function archiveReview(id: string): Promise<void> {
  const { row, project } = await findReview(id);
  if (row.worktree === reviewPath(project, row.number)) {
    const ws = await codeGitHub().workspace(project);
    await ws.removeWorktree(project.checkoutPath, row.worktree);
  }
  if (row.threadId) {
    await archiveCodeThread(row.threadId, true).catch((error: unknown) => {
      logger.warn({ error, threadId: row.threadId }, "Code: could not archive the review thread");
    });
  }
  await db
    .update(codeReviews)
    .set({ worktree: null, archivedAt: new Date(), updatedAt: new Date() })
    .where(eq(codeReviews.id, id));
}

export async function reviewComments(id: string) {
  await findReview(id);
  return threadReview(reviewKey(id), "github");
}

function toGitHubComment(d: ReviewDraft): ReviewCommentInput {
  return {
    path: d.path,
    side: d.side === "old" ? "LEFT" : "RIGHT",
    line: d.endLine,
    ...(d.startLine !== d.endLine ? { startLine: d.startLine } : {}),
    body: d.body,
  };
}

export async function submitReview(
  id: string,
  input: { event: ReviewVerdict; body?: string },
): Promise<{ url: string; comments: number }> {
  const { row, project } = await findReview(id);
  if (row.mine && input.event !== "COMMENT") {
    throw Boom.badRequest(
      "GitHub does not let you approve or request changes on your own pull request. Submit it as a comment.",
    );
  }
  const body = input.body?.trim() ?? "";
  if (input.event === "REQUEST_CHANGES" && !body) {
    throw Boom.badRequest("Say what to change: GitHub needs a summary to request changes.");
  }
  const github = await codeGitHub().client(project);
  const { result, sent } = await threadReview(reviewKey(id), "github").send(
    async (_message, drafts) => {
      if (input.event === "COMMENT" && !body && drafts.length === 0) {
        throw Boom.badRequest("Add a comment or a summary first.");
      }
      return github.submitReview(repoOf(project), row.number, {
        commitId: row.headSha,
        event: input.event,
        body,
        comments: drafts.map(toGitHubComment),
      });
    },
  );
  await db
    .update(codeReviews)
    .set({ reviewedSha: row.headSha, updatedAt: new Date() })
    .where(eq(codeReviews.id, id));
  return { url: result.url, comments: sent };
}

export async function sendCommentsToThread(
  id: string,
): Promise<{ threadId: string; sent: number }> {
  const { row, project } = await findReview(id);
  const threadId = await codingThreadOf(project.id, row.number);
  if (!threadId || !codeHub()?.resolve(threadId)) {
    throw Boom.notFound("No Code thread opened this pull request.");
  }
  const { sent } = await threadReview(reviewKey(id), "github").send(async (message) => {
    if (message === null) throw Boom.badRequest("No comments to send.");
    await sendTurn(threadId, { message }, { trigger: "owner" });
  });
  return { threadId, sent };
}

export async function reviewThreads(id: string): Promise<PullThreadsView> {
  const { row, project } = await findReview(id);
  const github = await codeGitHub().client(project);
  const pr = await github.snapshot(repoOf(project), row.number);
  return {
    headSha: pr.headSha,
    threads: pr.threads.map((t) => ({
      id: t.id,
      path: t.path,
      side: t.side === "LEFT" ? "old" : "new",
      line: t.line,
      startLine: t.startLine ?? null,
      resolved: t.resolved,
      outdated: t.outdated,
      comments: t.comments.map((c) => ({
        id: c.id,
        author: c.author.login,
        bot: c.author.type === "bot",
        body: c.body,
        createdAt: c.createdAt,
      })),
    })),
  };
}

export async function replyToReviewThread(id: string, threadId: string, body: string) {
  const { project } = await findReview(id);
  const github = await codeGitHub().client(project);
  await github.replyToThread(threadId, body);
}

export async function resolveReviewThread(id: string, threadId: string) {
  const { project } = await findReview(id);
  const github = await codeGitHub().client(project);
  await github.resolveThread(threadId);
}

async function ownWorktree(id: string) {
  const found = await reviewWorktree(id);
  if (found.worktree !== reviewPath(found.project, found.row.number)) {
    throw Boom.conflict(
      "This review shows the coding thread's worktree, so these changes are that thread's. Discard or push them from the thread.",
    );
  }
  return found;
}

export async function pushReview(id: string, message: string): Promise<PushedReview> {
  const { row, project, worktree, ws } = await ownWorktree(id);
  const github = await codeGitHub().client(project);
  const pr = await github.snapshot(repoOf(project), row.number);
  if (pr.state !== "open") {
    throw Boom.badRequest("This pull request is closed: there is no branch to push to.");
  }
  if (!pr.headRepo) throw Boom.badRequest("The pull request's branch was deleted.");
  if (pr.fromFork && !pr.maintainerCanModify) {
    throw Boom.badRequest(
      `@${pr.author ?? row.author}'s fork does not allow edits from maintainers, so you cannot push to it. Post your changes as suggestions instead.`,
    );
  }
  const [dirty, head] = await Promise.all([ws.uncommitted(worktree), ws.headSha(worktree)]);
  if (dirty.length === 0 && head === row.headSha) {
    throw Boom.badRequest("You have not changed anything in this pull request.");
  }
  if (dirty.length > 0) {
    const { login } = await github.viewer().catch(viewerUnknown);
    await ws
      .commitAll(worktree, message, {
        name: login,
        email: `${login}@users.noreply.github.com`,
      })
      .catch(saying);
  }
  const sha = await ws.push(worktree, pr.headRepo, pr.headRef).catch(saying);
  await db
    .update(codeReviews)
    .set({ headSha: sha, updatedAt: new Date() })
    .where(eq(codeReviews.id, id));
  return { sha, branch: pr.headRef };
}

export async function discardReviewChanges(id: string): Promise<void> {
  const { row, worktree, ws } = await ownWorktree(id);
  await ws.discard(worktree, row.headSha).catch(saying);
}

function suggestion(lines: string[]): string {
  const longest = Math.max(2, ...lines.map((l) => /^`{3,}/.exec(l)?.[0].length ?? 0));
  const fence = "`".repeat(longest + 1);
  return `${fence}suggestion\n${lines.map((l) => `${l}\n`).join("")}${fence}`;
}

export async function suggestReviewChanges(id: string): Promise<SuggestedChanges> {
  const { row, worktree, ws } = await reviewWorktree(id);
  const files = await ws.files(worktree, row.headSha).catch(saying);
  const read = await Promise.all(
    files.map(async (file) => {
      if (file.status !== "modified" || file.binary) return { drafts: [], skipped: 1 };
      const [mine, pull, sides] = await Promise.all([
        ws.hunks(worktree, file.path, row.headSha, null),
        ws.hunks(worktree, file.path, `merge-base:${row.baseRef}:${row.headSha}`, row.headSha, 3),
        ws.file(worktree, file.path, row.headSha),
      ]);
      return suggestionsFor(file.path, mine, pull, sides.oldContent.split("\n"));
    }),
  );
  const drafts = read.flatMap((r) => r.drafts);
  const comments = threadReview(reviewKey(id), "github");
  await drafts.reduce<Promise<unknown>>(
    (previous, draft) => previous.then(() => comments.addDraft(draft)),
    Promise.resolve(),
  );
  const skipped = read.reduce((sum, r) => sum + r.skipped, 0);
  return { added: drafts.length, skipped };
}

function suggestionsFor(path: string, mine: Hunk[], pull: Hunk[], headLines: string[]) {
  const drafts: DraftInput[] = [];
  let skipped = 0;
  for (const hunk of mine) {
    const insertion = hunk.oldCount === 0;
    const start = insertion ? Math.max(hunk.oldStart, 1) : hunk.oldStart;
    const end = insertion ? start : hunk.oldStart + hunk.oldCount - 1;
    const inDiff = pull.some(
      (p) => p.newCount > 0 && start >= p.newStart && end < p.newStart + p.newCount,
    );
    if (!inDiff) {
      skipped += 1;
      continue;
    }
    const anchor = headLines[start - 1] ?? "";
    const lines = !insertion
      ? hunk.added
      : hunk.oldStart === 0
        ? [...hunk.added, anchor]
        : [anchor, ...hunk.added];
    drafts.push({
      path,
      side: "new",
      startLine: start,
      endLine: end,
      quote: headLines.slice(start - 1, end).join("\n"),
      body: suggestion(lines),
    });
  }
  return { drafts, skipped };
}

export async function reviewTerminal(id: string): Promise<ReviewTerminal> {
  const { worktree } = await reviewWorktree(id);
  return terminalIn(worktree);
}
