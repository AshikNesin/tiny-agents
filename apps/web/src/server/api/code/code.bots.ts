import { eq, inArray } from "drizzle-orm";
import type { CodeStore, CodeTaskRecord } from "@tiny-agents/agent";
import { parseRepo, repoSlug } from "@tiny-agents/github";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import {
  HarnessError,
  type HarnessInstance,
  type ThreadSummary,
  type TurnOutcome,
} from "@tiny-agents/code/server";
import { threadRef } from "./code.threads";
import type { CodeEngine } from "../../../shared/task-state";
import {
  botMessages,
  codeProjects,
  codeThreads,
  db,
  tasks,
  type CodeHandoff,
  type CodeProjectRow,
} from "../../db";
import { submitToBot } from "../bots/bots.conversation";
import { createDeliveries, type DeliveryRuntime } from "../bots/bots.delivery";
import { conversationOwner, ownerAttends, type ConversationBot } from "../bots/bots.owner";
import { codeHub, type SendLock } from "./code.hub";
import { createProject, listProjects, projectSettings } from "./code.projects";
import { archiveCodeThread } from "./code.lifecycle";
import { sendLocked, startFirstTurn, stopTurn, withSendLock, type SendTarget } from "./code.turns";
import {
  armHandoff,
  findHandoff,
  findHandoffByKey,
  listHandoffs,
  startHandoff,
} from "./code.handoffs";

const PREFERRED_WORKER = "t3code";
const FALLBACK_WORKER = "pi";

const SHARED_MSG =
  "Coding agents are the owner's: they can't be started, steered or read from a chat shared " +
  "with guests. Ask the owner to do it from one of their own chats or the Code page.";

const codePath = (threadId: string) => `/code/t/${encodeURIComponent(threadId)}`;

function instances(): HarnessInstance[] {
  return codeHub()?.instances() ?? [];
}

export function preferredWorker(): string | undefined {
  return instances().find((i) => i.id === PREFERRED_WORKER && usable(i))?.id;
}

function labelOf(threadId: string): string {
  const target = codeHub()?.resolve(threadId);
  if (target) return target.instance.label;
  return threadRef(threadId)?.instanceId ?? threadId;
}

async function taskRecords(
  wanted: ReadonlyArray<{ threadId: string; title?: string | null; finished?: boolean }>,
): Promise<CodeTaskRecord[]> {
  if (wanted.length === 0) return [];
  const ids = wanted.map((w) => w.threadId);
  const [rows, projects, summaries] = await Promise.all([
    db.select().from(codeThreads).where(inArray(codeThreads.id, ids)),
    listProjects(),
    codeHub()
      ?.list()
      .catch((error: unknown) => {
        logger.warn({ error }, "Code: could not list threads for a bot");
        return [];
      }) ?? [],
  ]);
  return wanted.map(({ threadId, title, finished }) => {
    const row = rows.find((r) => r.id === threadId);
    const project = projects.find((p) => p.id === row?.projectId);
    const summary = summaries.find((t) => t.id === threadId);
    return {
      task: threadId,
      worker: labelOf(threadId),
      title: summary?.title || row?.title || title || null,
      repo: project ? slugOf(project) : null,
      branch: row?.branch ?? null,
      state: summary ? stateOf(summary.status) : finished ? "done" : "working",
      pullRequest: summary?.pr?.url ?? null,
      url: codePath(threadId),
    };
  });
}

async function taskRecord(threadId: string, title?: string | null): Promise<CodeTaskRecord> {
  return (await taskRecords([{ threadId, title }]))[0]!;
}

async function ownerOf(conversationId: number): Promise<ConversationBot> {
  const owner = await conversationOwner(conversationId);
  if (!owner) throw Boom.notFound("No bot owns this conversation");
  return owner.bot;
}

async function turnOf(
  conversationId: number,
): Promise<{ bot: ConversationBot; shared: boolean; mayAdopt: boolean }> {
  const owner = await conversationOwner(conversationId);
  if (!owner) throw Boom.notFound("No bot owns this conversation");
  return {
    bot: owner.bot,
    shared: owner.kind === "chat" && owner.bot.shared,
    mayAdopt: ownerAttends(owner),
  };
}

async function ownedThread(bot: ConversationBot, threadId: string): Promise<boolean> {
  if (await findHandoff(bot.id, threadId)) return true;
  const row = await db.query.codeThreads.findFirst({
    where: eq(codeThreads.id, threadId),
    columns: { projectId: true },
  });
  return bot.projectId !== null && row?.projectId === bot.projectId;
}

const NO_PROJECT =
  "This chat's project was removed. Ask the owner to add the repository again under Code, Settings, Projects.";

async function chatProject(projectId: string): Promise<CodeProjectRow | undefined> {
  return db.query.codeProjects.findFirst({ where: eq(codeProjects.id, projectId) });
}

const THREADS_LISTED = 20;

function stateOf(status: ThreadSummary["status"]): string {
  const group = status ? GROUP_LABEL[status.group] : "unknown";
  return status?.reason ? `${group} (${status.reason})` : group;
}

const GROUP_LABEL: Record<NonNullable<ThreadSummary["status"]>["group"], string> = {
  "needs-you": "needs the owner",
  working: "working",
  review: "in review",
  done: "done",
};

const usable = (i: HarnessInstance) => i.status().state !== "disabled";

function pickHarness(name?: string): HarnessInstance | { error: string } {
  const all = instances();
  const ready = all.filter(usable);
  if (name) {
    const found = all.find((i) => i.id === name);
    if (!found) {
      return {
        error: `No worker "${name}". Available: ${ready.map((i) => i.id).join(", ") || "none"}.`,
      };
    }
    const status = found.status();
    return status.state === "disabled"
      ? { error: `${found.label} is not set up: ${status.detail ?? "see Code, Settings"}` }
      : found;
  }
  const preferred = ready.find((i) => i.id === PREFERRED_WORKER);
  return preferred ?? fallbackHarness(ready);
}

function fallbackHarness(
  ready: HarnessInstance[],
  project?: CodeProjectRow,
): HarnessInstance | { error: string } {
  const projectDefault = ready.find(
    (i) => i.id === project?.defaultInstanceId && i.id !== PREFERRED_WORKER,
  );
  const picked =
    projectDefault ??
    ready.find((i) => i.id === FALLBACK_WORKER) ??
    ready.find((i) => i.id !== PREFERRED_WORKER) ??
    ready[0];
  return picked ?? { error: "No coding worker is configured." };
}

async function outcomeOf(threadId: string): Promise<{
  id: string;
  instance: HarnessInstance;
  nativeId: string;
  outcome: TurnOutcome;
} | null> {
  const target = codeHub()?.resolve(threadId);
  if (!target) return null;
  try {
    return { ...target, outcome: await target.instance.outcome(target.nativeId) };
  } catch (error) {
    if (error instanceof HarnessError && error.status === 404) return null;
    throw error;
  }
}

const slugOf = (project: CodeProjectRow) => `${project.repoOwner}/${project.repoName}`;

const named = (all: CodeProjectRow[], name: string) => {
  const wanted = name.trim().toLowerCase();
  const repo = parseRepo(name.trim());
  const slug = repo ? repoSlug(repo).toLowerCase() : wanted;
  return all.find((p) => p.name.toLowerCase() === wanted || slugOf(p).toLowerCase() === slug);
};

async function lastUsedProject(
  botId: string,
  conversationId: number,
  all: CodeProjectRow[],
): Promise<CodeProjectRow | undefined> {
  const last = (await listHandoffs(botId)).find(
    (h) => h.conversationId === String(conversationId) && h.cwd,
  );
  return last && all.find((p) => slugOf(p) === last.cwd);
}

async function pickProject(
  botId: string,
  conversationId: number,
  name?: string,
): Promise<CodeProjectRow | { error: string }> {
  const all = await listProjects();
  if (name?.trim()) {
    const found = named(all, name);
    if (found) return found;
    if (!parseRepo(name.trim())) {
      return {
        error: `No project "${name}". Projects: ${all.map((p) => p.name).join(", ") || "none"}. Pass owner/name to add a repository.`,
      };
    }
    try {
      return await createProject({ repo: name.trim() });
    } catch (error) {
      return {
        error: `Could not add ${name}: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  if (all.length === 1) return all[0]!;
  const last = await lastUsedProject(botId, conversationId, all);
  if (last) return last;
  if (all.length === 0) {
    return { error: "There is no project yet. Pass project as owner/name to add the repository." };
  }
  return { error: `Say which project: ${all.map((p) => p.name).join(", ")}.` };
}

type Picked = { instance: HarnessInstance; notice?: string };

function harnessFor(
  project: CodeProjectRow,
  name: string | undefined,
  engine: CodeEngine,
): Picked | { error: string } {
  if (name) {
    const named = pickHarness(name);
    return "error" in named ? named : { instance: named };
  }
  const all = instances();
  const ready = all.filter(usable);
  if (engine !== "here") {
    const preferred = ready.find((i) => i.id === PREFERRED_WORKER);
    if (preferred) return { instance: preferred };
  }
  const fallback = fallbackHarness(ready, project);
  if ("error" in fallback || engine === "here") {
    return "error" in fallback ? fallback : { instance: fallback };
  }
  const t3 = all.find((i) => i.id === PREFERRED_WORKER);
  if (!t3) return { instance: fallback };
  const why = t3.status().detail;
  return {
    instance: fallback,
    notice:
      `${t3.label} cannot be reached now${why ? ` (${why})` : ""}, so this runs on ` +
      `${fallback.label} here instead. Tell the owner.`,
  };
}

async function codeEngineOf(conversationId: number): Promise<CodeEngine> {
  const task = await db.query.tasks.findFirst({
    where: eq(tasks.conversationId, String(conversationId)),
    columns: { codeEngine: true },
  });
  return task?.codeEngine ?? "auto";
}

type StartInput = Parameters<CodeStore["start"]>[0];
type SendInput = Parameters<CodeStore["send"]>[0];

async function claimedBefore(row: CodeHandoff): Promise<CodeTaskRecord | { error: string }> {
  if (row.threadId !== null) return taskRecord(row.threadId, row.title);
  return {
    error:
      "This start was interrupted by a restart before its thread was recorded, so it was not repeated (that could start the work twice). Tell the owner, and start it again only if they ask.",
  };
}

async function scopedProject(
  bot: ConversationBot,
  conversationId: number,
  name?: string,
): Promise<CodeProjectRow | { error: string }> {
  if (!bot.projectId) return pickProject(bot.id, conversationId, name);
  const project = await chatProject(bot.projectId);
  if (!project) return { error: NO_PROJECT };
  if (name?.trim() && !named([project], name)) {
    return {
      error: `This chat works only in ${project.name}. Ask the owner to use that project's chat.`,
    };
  }
  return project;
}

async function startOnce(
  bot: ConversationBot,
  input: StartInput,
): Promise<CodeTaskRecord | { error: string }> {
  const botId = bot.id;
  const existing = await findHandoffByKey(input.idempotencyKey);
  if (existing) return claimedBefore(existing);
  const project = await scopedProject(bot, input.conversationId, input.project);
  if ("error" in project) return project;
  const picked = harnessFor(project, input.worker, await codeEngineOf(input.conversationId));
  if ("error" in picked) return picked;
  const { instance } = picked;
  let notice = picked.notice;
  const caps = instance.capabilities();
  const claim = {
    botId,
    conversationId: String(input.conversationId),
    idempotencyKey: input.idempotencyKey,
    task: input.brief,
    cwd: slugOf(project),
  };
  const row = await startHandoff(claim, async () => {
    const started = await startFirstTurn(
      project,
      instance,
      {
        message: input.brief,
        requester: bot.name,
        ...(input.model ? { model: input.model } : {}),
        ...(caps.settings.defaultPermissionMode
          ? { permissionMode: caps.settings.defaultPermissionMode }
          : {}),
      },
      { trigger: "bot" },
    );
    notice = started.notice ?? notice;
    return started.threadId;
  });
  if (!row) return claimedBefore((await findHandoffByKey(input.idempotencyKey))!);
  codeHub()?.handedOff(row.threadId);
  const record = await taskRecord(row.threadId, row.title);
  return notice ? { ...record, notice } : record;
}

async function sendArmed(
  lock: SendLock,
  botId: string,
  target: SendTarget,
  input: SendInput,
): Promise<{ status: "accepted" | "queued" } | { error: "not_found" }> {
  const threadId = target.id;
  const conversationId = String(input.conversationId);
  const armed = await armHandoff(botId, threadId, conversationId, async () => {
    const found = await outcomeOf(threadId);
    if (!found) return undefined;
    return {
      botId,
      conversationId,
      idempotencyKey: input.idempotencyKey,
      task: input.message,
      ...(found.outcome.cwd ? { cwd: found.outcome.cwd } : {}),
      threadId,
      title: found.outcome.title,
    };
  });
  if (!armed) return { error: "not_found" };
  try {
    return await sendLocked(
      lock,
      target,
      { message: input.message, ...(input.queue ? { queue: true } : {}) },
      { trigger: "bot" },
      armed.adopted,
    );
  } catch (error) {
    await armed.undo();
    if (error instanceof HarnessError && error.status === 404) return { error: "not_found" };
    throw error;
  }
}

const NO_TASK = "There is no such task. Use code_list.";

async function taskOf(
  turn: { bot: ConversationBot; mayAdopt: boolean },
  conversationId: number,
  task: string | undefined,
  adopting: boolean,
): Promise<string | { error: string }> {
  if (task) {
    const owned = await ownedThread(turn.bot, task);
    return owned || (adopting && turn.mayAdopt) ? task : { error: NO_TASK };
  }
  const latest = (await listHandoffs(turn.bot.id)).find(
    (h) => h.conversationId === String(conversationId),
  );
  return latest?.threadId ?? { error: "This chat has no task yet. Pass task (see code_list)." };
}

export const codeStore: CodeStore = {
  async workers() {
    const fallback = pickHarness();
    return instances()
      .filter(usable)
      .map((i) => ({
        id: i.id,
        label: i.label,
        isDefault: "id" in fallback && fallback.id === i.id,
      }));
  },

  async projects() {
    return (await listProjects()).map((p) => ({ name: p.name, repo: slugOf(p) }));
  },

  async start(input) {
    const turn = await turnOf(input.conversationId);
    if (turn.shared) return { error: SHARED_MSG };
    const work = () => startOnce(turn.bot, input);
    return codeHub()?.serial(`start:${input.idempotencyKey}`, work) ?? work();
  },

  async send(input) {
    const turn = await turnOf(input.conversationId);
    if (turn.shared) return { error: SHARED_MSG };
    const task = await taskOf(turn, input.conversationId, input.task, true);
    if (typeof task !== "string") return task;
    const sent = await withSendLock(task, async (current, lock) =>
      current ? sendArmed(lock, turn.bot.id, current, input) : { error: "not_found" as const },
    );
    return "error" in sent ? { error: NO_TASK } : { ...sent, task };
  },

  async read(input) {
    const turn = await turnOf(input.conversationId);
    if (turn.shared) return { error: SHARED_MSG };
    const task = await taskOf(turn, input.conversationId, input.task, true);
    if (typeof task !== "string") return task;
    const found = await outcomeOf(task);
    if (!found) return { error: NO_TASK };
    const { id, instance, outcome } = found;
    let changedFiles;
    if (outcome.cwd && instance.diffFiles) {
      changedFiles = await instance
        .diffFiles(outcome.cwd, "working")
        .then((files) =>
          files.map((f) => ({
            path: f.path,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
          })),
        )
        .catch((error: unknown) => {
          logger.warn({ error, threadId: task }, "Code: could not list a thread's diff");
          return undefined;
        });
    }
    const record = await taskRecord(id, outcome.title);
    return {
      ...record,
      state: outcome.working ? "working" : outcome.failed ? "stopped with an error" : record.state,
      text: outcome.text,
      ...(changedFiles ? { changedFiles } : {}),
    };
  },

  async list(conversationId) {
    const turn = await turnOf(conversationId);
    if (turn.shared) return [];
    const hub = codeHub();
    if (turn.bot.projectId && hub) {
      const threads = (await hub.list())
        .filter((thread) => thread.projectId === turn.bot.projectId && thread.role !== "review")
        .slice(0, THREADS_LISTED);
      return taskRecords(threads.map((t) => ({ threadId: t.id, title: t.title })));
    }
    return taskRecords(
      (await listHandoffs(turn.bot.id)).map((h) => ({
        threadId: h.threadId,
        title: h.title,
        finished: h.status === "finished",
      })),
    );
  },

  async stop(input) {
    const turn = await turnOf(input.conversationId);
    if (turn.shared) return { error: SHARED_MSG };
    const task = await taskOf(turn, input.conversationId, input.task, false);
    if (typeof task !== "string") return task;
    const found = await outcomeOf(task);
    if (!found) return { error: NO_TASK };
    let stopped = false;
    if (found.outcome.working) {
      try {
        await stopTurn(found);
        stopped = true;
      } catch (error) {
        if (!(error instanceof HarnessError)) throw error;
        return { error: `${found.instance.label} did not stop it: ${error.message}` };
      }
    }
    if (input.archive) await archiveCodeThread(found.id, true);
    return { task: found.id, stopped, archived: Boolean(input.archive) };
  },

  async scope(conversationId) {
    const bot = await ownerOf(conversationId);
    const project = bot.projectId ? await chatProject(bot.projectId) : undefined;
    if (!project) return undefined;
    return {
      name: project.name,
      repo: slugOf(project),
      baseBranch: project.baseBranch,
      instructions: projectSettings(project.settings).instructions,
    };
  },
};

export interface HandoffFinish {
  botId: string;
  conversationId: string | null;
  requestId: string;
  text: string;
  from: string;
}

export async function deliverHandoffFinish(
  rt: DeliveryRuntime,
  finish: HandoffFinish,
): Promise<void> {
  const peer = { kind: "reply" as const, name: finish.from };
  const submission = { requestId: finish.requestId, text: finish.text, peer };
  const conversationId = finish.conversationId;
  const owner = conversationId ? await conversationOwner(conversationId) : undefined;
  if (conversationId && owner?.kind === "routine" && owner.bot.id === finish.botId) {
    await submitToBot(finish.botId, submission, rt, { unattendedConversationId: conversationId });
    return;
  }
  if (conversationId && owner?.kind === "task" && owner.bot.id === finish.botId) {
    await submitToBot(finish.botId, submission, rt, { ownConversationId: conversationId });
    return;
  }
  if (conversationId && owner?.kind === "delivery" && owner.bot.id === finish.botId) {
    const asked = await db.query.botMessages.findFirst({
      where: eq(botMessages.id, owner.deliveryId),
      columns: { replyToBotId: true },
    });
    await createDeliveries(rt).deliver({
      requestId: finish.requestId,
      kind: "send",
      toBotId: finish.botId,
      fromBotId: null,
      replyToBotId: asked?.replyToBotId ?? null,
      conversationId,
      text: finish.text,
      prompt: finish.text,
      peer,
    });
    return;
  }
  await submitToBot(finish.botId, submission, rt);
}
