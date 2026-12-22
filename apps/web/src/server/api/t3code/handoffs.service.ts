import { eq, inArray } from "drizzle-orm";
import type { CodeRoute, CodeStore, CodeTaskRecord } from "@tiny-agents/agent";
import { T3Refused } from "@tiny-agents/t3code";
import { Boom } from "@groot/core/errors";
import { handoffStatusLabels } from "../../../shared/machines/handoff";
import type { CodeHandoffData, HandoffPullRequest } from "../../../shared/api/t3code";
import { bots, db, tasks, type HandoffRow } from "../../db";
import { conversationOwner, type ConversationBot } from "../bots/bots.owner";
import { isT3CodeDown, problemOf, t3code } from "./t3code.client";
import { repoRef } from "./handoffs.sandbox-shell";
import {
  checksOf,
  claimHandoff,
  handoffById,
  handoffByKey,
  handoffsOfBot,
  pullsOf,
  recentHandoffs,
  threadsOf,
  verificationOf,
} from "./handoffs.store";
import { NO_SANDBOX, sandboxWorker, workerOf } from "./handoffs.worker";

const TITLE_MAX = 80;

const SHARED_MSG =
  "Coding work is the owner's: it can't be started, steered or read from a chat shared with " +
  "guests. Ask the owner to do it from one of their own chats.";

const NO_TASK = "There is no such task. Pass the task id code_start gave.";

function titleOf(brief: string): string {
  const line =
    brief
      .split("\n")
      .map((text) => text.replace(/^Goal:\s*/, "").trim())
      .find(Boolean) ?? "Coding task";
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1).trimEnd()}…` : line;
}

const NO_REPO =
  'A sandbox run needs repo as owner/name, for example "acme/shop". Ask the owner which repository, then call code_start again.';

function downReason(error: unknown): string {
  if (error instanceof T3Refused) return "refusing work";
  return {
    not_set_up: "not set up",
    no_orchestrator: "not set up: it has no orchestrator thread",
    sign_in: "signed out",
    unreachable: "unreachable",
  }[problemOf(error)];
}

async function route(input: {
  conversationId: number;
  where: "t3" | "sandbox";
  repo?: string;
}): Promise<CodeRoute | { error: string }> {
  const turn = await turnOf(input.conversationId);
  if (turn.shared) return { error: SHARED_MSG };
  const repo = input.repo ? repoRef(input.repo) : undefined;
  const sandbox = sandboxWorker()?.ready() === true;
  if (input.where === "sandbox") {
    if (!repo) return { error: NO_REPO };
    return sandbox ? { where: "sandbox", note: null } : { error: NO_SANDBOX };
  }
  try {
    await t3code().check();
    return { where: "t3" };
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
    if (repo && sandbox) return { where: "sandbox", note: `T3 Code was ${downReason(error)}` };
    return { where: "t3" };
  }
}

function recordOf(row: HandoffRow): CodeTaskRecord {
  return {
    task: row.id,
    title: row.title,
    repo: row.repo,
    state: handoffStatusLabels[row.status].label.toLowerCase(),
    summary: row.summary,
    question: row.question,
    threads: threadsOf(row).map((thread) => thread.link),
    pullRequests: pullsOf(row).map((pull) => pull.url),
    worker: row.worker,
    note: row.workerNote,
  };
}

async function turnOf(conversationId: number): Promise<{ bot: ConversationBot; shared: boolean }> {
  const owner = await conversationOwner(conversationId);
  if (!owner) throw Boom.notFound("No bot owns this conversation");
  return { bot: owner.bot, shared: owner.kind === "chat" && owner.bot.shared };
}

async function taskOf(
  bot: ConversationBot,
  conversationId: number,
  task: string | undefined,
): Promise<HandoffRow | { error: string }> {
  if (task) {
    const row = await handoffById(task);
    return row?.botId === bot.id ? row : { error: NO_TASK };
  }
  const latest = (await handoffsOfBot(bot.id)).find(
    (row) => row.conversationId === String(conversationId),
  );
  return latest ?? { error: "This chat has no coding task yet. Start one with code_start." };
}

export const codeStore: CodeStore = {
  route,

  async start(input) {
    const turn = await turnOf(input.conversationId);
    if (turn.shared) return { error: SHARED_MSG };
    const sandbox = input.route.where === "sandbox" ? input.route : undefined;
    const row =
      (await handoffByKey(input.idempotencyKey)) ??
      (await claimHandoff({
        botId: turn.bot.id,
        conversationId: String(input.conversationId),
        idempotencyKey: input.idempotencyKey,
        title: titleOf(input.brief),
        brief: input.brief,
        ...(input.repo ? { repo: input.repo } : {}),
        ...(sandbox ? { worker: "sandbox" as const, workerNote: sandbox.note } : {}),
      }));
    const started = await workerOf(row).start(row, turn.bot.name);
    return "error" in started ? started : recordOf(started);
  },

  async send(input) {
    const turn = await turnOf(input.conversationId);
    if (turn.shared) return { error: SHARED_MSG };
    const row = await taskOf(turn.bot, input.conversationId, input.task);
    if ("error" in row) return row;
    return (
      (await workerOf(row).send(row, input.message, input.idempotencyKey)) ?? {
        task: row.id,
        worker: row.worker,
      }
    );
  },

  async stop(input) {
    const turn = await turnOf(input.conversationId);
    if (turn.shared) return { error: SHARED_MSG };
    const row = await taskOf(turn.bot, input.conversationId, input.task);
    if ("error" in row) return row;
    const result = await workerOf(row).stop(row);
    return "error" in result ? result : { task: row.id, worker: row.worker, ...result };
  },
};

function pullsView(row: HandoffRow): HandoffPullRequest[] {
  const verification = verificationOf(row);
  const facts = verification && verification.state !== "unchecked" ? verification.pulls : [];
  return pullsOf(row).map((claim) => {
    const fact = facts.find((one) => one.url === claim.url);
    return {
      url: claim.url,
      state: fact?.state ?? "unchecked",
      ci: fact?.ci ?? null,
      headSha: fact?.headSha ?? null,
      autoMerge: fact?.autoMerge ?? false,
      claimedMerged: claim.merged,
    };
  });
}

function githubView(row: HandoffRow): CodeHandoffData["github"] {
  const verification = verificationOf(row);
  if (!verification) return null;
  return {
    state: verification.state,
    checkedAt: verification.checkedAt,
    reason: verification.state === "unchecked" ? verification.reason : null,
  };
}

export async function viewHandoffs(rows: HandoffRow[]): Promise<CodeHandoffData[]> {
  if (rows.length === 0) return [];
  const conversations = rows.flatMap((row) => row.conversationId ?? []);
  const [names, inTasks] = await Promise.all([
    db
      .select({ id: bots.id, name: bots.name })
      .from(bots)
      .where(inArray(bots.id, [...new Set(rows.map((row) => row.botId))])),
    conversations.length === 0
      ? []
      : db
          .select({ conversationId: tasks.conversationId })
          .from(tasks)
          .where(inArray(tasks.conversationId, conversations)),
  ]);
  const taskConversations = new Set(inTasks.map((task) => task.conversationId));
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    repo: row.repo,
    status: row.status,
    summary: row.summary,
    question: row.question,
    threads: threadsOf(row),
    pullRequests: pullsView(row),
    checks: checksOf(row),
    github: githubView(row),
    worker: row.worker,
    workerNote: row.workerNote,
    bot: { id: row.botId, name: names.find((bot) => bot.id === row.botId)?.name ?? "" },
    conversationId: row.conversationId,
    inTask: row.conversationId !== null && taskConversations.has(row.conversationId),
    dismissed: row.dismissedAt !== null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function listHandoffs(): Promise<CodeHandoffData[]> {
  return viewHandoffs(await recentHandoffs());
}

export async function getHandoff(id: string): Promise<HandoffRow> {
  const row = await handoffById(id);
  if (!row) throw Boom.notFound("No such hand-off");
  return row;
}

export async function viewHandoff(id: string): Promise<CodeHandoffData> {
  return (await viewHandoffs([await getHandoff(id)]))[0]!;
}

export async function taskIdOfConversation(conversationId: string): Promise<string | undefined> {
  const task = await db.query.tasks.findFirst({
    where: eq(tasks.conversationId, conversationId),
    columns: { id: true },
  });
  return task?.id;
}
