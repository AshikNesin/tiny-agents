import { logger } from "@groot/core/logger";
import type { TurnOutcome } from "@tiny-agents/code/server";
import { repoSlug } from "@tiny-agents/github";
import { app } from "../../app-root";
import { codeGitHub } from "./code.github";
import type { CodeHub } from "./code.hub";
import { projectSettings, projectThread, repoOf, scriptsFor } from "./code.projects";
import { runsOf } from "./code.runs";
import { sendTurn } from "./code.turns";

export const CHECK_WORKFLOW = "check";
export const MAX_CHECK_BOUNCES = 2;
const BOUNCE_TAIL = 3_000;
const REPORT_TAIL = 600;

export type TurnFinish = { bounced: true } | { bounced: false; lines: string[] };

export interface PublishedPull {
  url: string;
  draft: boolean;
}

export type Publisher = (threadId: string) => Promise<PublishedPull | undefined>;

export function offerPublisher(publisher: Publisher): () => void {
  const root = app();
  root.codePublisher = publisher;
  return () => {
    if (root.codePublisher === publisher) root.codePublisher = undefined;
  };
}

const tail = (text: string, max: number) =>
  text.length > max ? `…${text.slice(text.length - max)}` : text;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function checkBounces(runs: ReadonlyArray<{ trigger: string; workflow: string | null }>) {
  let count = 0;
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = runs[i]!;
    if (run.trigger !== "workflow" || run.workflow !== CHECK_WORKFLOW) break;
    count += 1;
  }
  return count;
}

async function pullLine(threadId: string): Promise<string> {
  const publisher = app().codePublisher;
  if (!publisher) return "No pull request: nothing here opens them.";
  try {
    const pull = await publisher(threadId);
    if (!pull) return "No pull request: the branch has no commits of its own yet.";
    return `${pull.draft ? "Draft pull request" : "Pull request"}: ${pull.url}`;
  } catch (error) {
    return `No pull request: ${reason(error)}`;
  }
}

export async function finishTurn(
  hub: CodeHub,
  threadId: string,
  outcome: Pick<TurnOutcome, "failed">,
): Promise<TurnFinish> {
  const found = await projectThread(threadId);
  if (!found?.thread.branch || outcome.failed) return { bounced: false, lines: [] };
  const { thread, project } = found;
  const branch = found.thread.branch;
  const settings = projectSettings(project.settings);
  const repo = repoOf(project);
  const lines: string[] = [];

  if (hub.resolve(threadId)?.instance.remote) {
    const github = await codeGitHub().client(project);
    if (!(await github.branchHead(repo, branch))) {
      return {
        bounced: false,
        lines: [
          `The branch \`${branch}\` is not on ${repoSlug(repo)} yet, so nothing can be reviewed.`,
        ],
      };
    }
    const diff = await github.compare(repo, project.baseBranch, branch);
    lines.push(
      `Branch \`${branch}\`: ${diff.ahead} commit(s), ${diff.files} file(s), +${diff.additions} -${diff.deletions}.`,
    );
    if (settings.autoPublish && diff.ahead > 0) lines.push(await pullLine(threadId));
    return { bounced: false, lines };
  }

  if (!thread.worktree) return { bounced: false, lines };
  const ws = await codeGitHub().workspace(project);
  const { check } = await scriptsFor(project, ws, thread.worktree);
  if (check) {
    const result = await ws.runScript(thread.worktree, check);
    if (!result.ok) {
      const output = result.output || "It exited with an error and printed nothing.";
      if (checkBounces(await runsOf(threadId)) < MAX_CHECK_BOUNCES) {
        await sendTurn(
          threadId,
          {
            message: `The project's check \`${check}\` fails after your last turn. Fix what it reports, run it again, then say what you changed.\n\n\`\`\`\n${tail(output, BOUNCE_TAIL)}\n\`\`\``,
          },
          { trigger: "workflow", workflow: CHECK_WORKFLOW },
        );
        logger.info({ threadId }, "Code: the check failed, so the turn went back to the worker");
        return { bounced: true };
      }
      lines.push(
        `Check \`${check}\` still fails after ${MAX_CHECK_BOUNCES} fix attempts, so no pull request was opened:\n\`\`\`\n${tail(output, REPORT_TAIL)}\n\`\`\``,
      );
      return { bounced: false, lines };
    }
    lines.push(`Check \`${check}\` passed.`);
  }
  if (settings.autoPublish) lines.push(await pullLine(threadId));
  return { bounced: false, lines };
}
