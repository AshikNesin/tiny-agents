import type { BotListEntry } from "../../shared/api/bots";
import type { PullReviewView } from "../../shared/api/reviews";
import type { Task } from "../../shared/api/tasks";
import { taskStateLabels, type TaskState } from "../../shared/task-state";
import { groupBots } from "./bot-groups";
import type { ThreadSummary } from "./code/api";
import { activeThreads, groupOf } from "./code/list";

export type InboxRow =
  | { kind: "task"; key: string; at: string; task: Task }
  | { kind: "bot"; key: string; at: string; bot: BotListEntry }
  | { kind: "thread"; key: string; at: string; thread: ThreadSummary }
  | { kind: "review"; key: string; at: string; review: PullReviewView };

type InboxState = Exclude<TaskState, "done">;

export interface InboxSection {
  state: InboxState;
  label: string;
  rows: InboxRow[];
}

const ORDER: InboxState[] = ["needs_you", "review", "working", "waiting", "suggested", "todo"];

const THREAD_STATE: Record<ReturnType<typeof groupOf>, InboxState | undefined> = {
  "needs-you": "needs_you",
  working: "working",
  review: "review",
  done: undefined,
};

const newestFirst = (a: InboxRow, b: InboxRow) =>
  new Date(b.at).getTime() - new Date(a.at).getTime();

function dueFirst(a: InboxRow, b: InboxRow): number {
  const dueA = a.kind === "task" ? a.task.dueAt : null;
  const dueB = b.kind === "task" ? b.task.dueAt : null;
  if (dueA && dueB) return new Date(dueA).getTime() - new Date(dueB).getTime();
  if (dueA || dueB) return dueA ? -1 : 1;
  return newestFirst(a, b);
}

export function inboxSections(
  tasks: readonly Task[],
  bots: readonly BotListEntry[],
  threads: readonly ThreadSummary[],
  reviews: readonly PullReviewView[],
): InboxSection[] {
  const byState = new Map<InboxState, InboxRow[]>();
  const add = (state: InboxState, row: InboxRow) => {
    const rows = byState.get(state);
    if (rows) rows.push(row);
    else byState.set(state, [row]);
  };
  for (const task of tasks) {
    if (task.state === "done") continue;
    add(task.state, { kind: "task", key: `task-${task.id}`, at: task.updatedAt, task });
  }
  const { needsYou, working } = groupBots([...bots]);
  for (const bot of needsYou) {
    add("needs_you", { kind: "bot", key: `bot-${bot.id}`, at: bot.lastActivityAt, bot });
  }
  for (const bot of working) {
    add("working", { kind: "bot", key: `bot-${bot.id}`, at: bot.lastActivityAt, bot });
  }
  for (const thread of activeThreads(threads)) {
    const state = THREAD_STATE[groupOf(thread)];
    if (state)
      add(state, { kind: "thread", key: `thread-${thread.id}`, at: thread.updatedAt, thread });
  }
  for (const review of reviews) {
    if (review.archived) continue;
    add(review.reviewing ? "working" : "review", {
      kind: "review",
      key: `review-${review.id}`,
      at: review.updatedAt,
      review,
    });
  }
  return ORDER.flatMap((state) => {
    const rows = byState.get(state);
    if (!rows) return [];
    return [
      {
        state,
        label: taskStateLabels[state].label,
        rows: rows.sort(state === "todo" ? dueFirst : newestFirst),
      },
    ];
  });
}

function countText(count: number, noun: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

function waitsText(approvals: number, questions: number): string {
  const parts = [
    approvals > 0 ? countText(approvals, "approval") : "",
    questions > 0 ? countText(questions, "question") : "",
  ].filter(Boolean);
  return `${parts.join(" and ")} waiting for you`;
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .find((line) => line.trim())
      ?.trim() ?? ""
  );
}

export function taskLine(task: Task): string {
  const bot = task.bot?.name ?? "A bot";
  switch (task.state) {
    case "needs_you":
      return task.waits.approvals + task.waits.questions > 0
        ? waitsText(task.waits.approvals, task.waits.questions)
        : (task.trouble ?? task.code.find((run) => run.attention)?.attention ?? "");
    case "review":
    case "done":
      return firstLine(task.result ?? task.description);
    case "working": {
      const run = task.code.find((code) => code.running);
      return run ? `Coding: ${run.title}` : `${bot} is working on it`;
    }
    case "waiting":
      return `Waiting on ${task.waitingFor ?? "someone"}`;
    case "suggested":
      return task.description || `Suggested by ${bot}`;
    case "todo":
      return firstLine(task.description);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function briefOf(tasks: readonly Task[], now: number): string {
  const count = (state: Task["state"]) => tasks.filter((task) => task.state === state).length;
  const watches = tasks.filter((task) => task.origin === "watch" && task.state !== "done").length;
  const parked = tasks.filter((task) => task.state === "waiting" && task.origin !== "watch").length;
  const finished = tasks.filter(
    (task) =>
      task.state === "done" &&
      task.bot !== null &&
      task.completedAt !== null &&
      now - new Date(task.completedAt).getTime() < DAY_MS,
  ).length;
  const parts = [
    finished > 0 ? `${finished} finished in the last day` : "",
    count("needs_you") > 0 ? `${count("needs_you")} need you` : "",
    count("review") > 0 ? `${count("review")} ready for review` : "",
    count("suggested") > 0 ? `${count("suggested")} suggested` : "",
    parked > 0 ? `${parked} waiting on someone else` : "",
    watches === 1 ? "1 watch" : watches > 1 ? `${watches} watches` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

export function originLine(task: Task): string {
  switch (task.origin) {
    case "suggestion":
      return `Suggested by ${task.bot?.name ?? "a bot"}`;
    case "watch":
      return "A watch you set";
    case "bot":
      return "Found by a watch";
    case "schedule":
      return "Started by a schedule";
    case "you":
      return "Started by you";
  }
}

export function reviewLine(review: PullReviewView): string {
  const where = `${review.repo}#${review.number} by ${review.author}`;
  if (review.reviewing) return `Reading ${where}`;
  const open = review.findings.filter((finding) => finding.state === "open").length;
  return open > 0 ? `${countText(open, "finding")} to look at · ${where}` : where;
}

export function botLine(bot: BotListEntry): string {
  return bot.approvals + bot.questions > 0
    ? waitsText(bot.approvals, bot.questions)
    : "Replying in its chat";
}

export function needsYouCount(sections: readonly InboxSection[]): number {
  return sections.find((section) => section.state === "needs_you")?.rows.length ?? 0;
}
