import dayjs from "dayjs";
import type { BotListEntry } from "../../../shared/api/bots";
import { asksOwner } from "../../../shared/machines/handoff";
import type { CodeHandoff } from "../../t3code/contract";
import type { Task } from "../contract";
import { taskStateLabels, type TaskState } from "../../../shared/task-state";
import { groupBots } from "../../../client/lib/bot-groups";

export type InboxRow =
  | { kind: "task"; key: string; at: string; task: Task }
  | { kind: "bot"; key: string; at: string; bot: BotListEntry }
  | { kind: "handoff"; key: string; at: string; handoff: CodeHandoff }
  | { kind: "t3code_sign_in"; key: string; at: string };

type InboxState = Exclude<TaskState, "done">;

export interface InboxSection {
  state: InboxState;
  label: string;
  rows: InboxRow[];
}

const ORDER: InboxState[] = ["needs_you", "review", "working", "waiting", "suggested", "todo"];

const newestFirst = (a: InboxRow, b: InboxRow) =>
  new Date(b.at).getTime() - new Date(a.at).getTime();

export type WaitStarts = Map<string, string>;

function oldestWaitFirst(rows: InboxRow[], waitStarts: WaitStarts): InboxRow[] {
  const since = (row: InboxRow) => new Date(waitStarts.get(row.key) ?? row.at).getTime();
  return rows.sort((a, b) => since(a) - since(b));
}

function rememberWaitStarts(rows: readonly InboxRow[], waitStarts: WaitStarts) {
  const waiting = new Set(rows.map((row) => row.key));
  for (const key of waitStarts.keys()) if (!waiting.has(key)) waitStarts.delete(key);
  for (const row of rows) if (!waitStarts.has(row.key)) waitStarts.set(row.key, row.at);
}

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
  handoffs: readonly CodeHandoff[],
  t3codeSignIn: { at: string } | null,
  waitStarts: WaitStarts = new Map(),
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
  for (const handoff of handoffs) {
    if (!asksOwner(handoff) || handoff.inTask) continue;
    add("needs_you", {
      kind: "handoff",
      key: `handoff-${handoff.id}`,
      at: handoff.updatedAt,
      handoff,
    });
  }
  if (t3codeSignIn) {
    add("needs_you", { kind: "t3code_sign_in", key: "t3code-sign-in", at: t3codeSignIn.at });
  }
  rememberWaitStarts(byState.get("needs_you") ?? [], waitStarts);
  return ORDER.flatMap((state) => {
    const rows = byState.get(state);
    if (!rows) return [];
    return [
      {
        state,
        label: taskStateLabels[state].label,
        rows:
          state === "needs_you"
            ? oldestWaitFirst(rows, waitStarts)
            : rows.sort(state === "todo" ? dueFirst : newestFirst),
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

function handoffLine(handoffs: readonly CodeHandoff[]): string | undefined {
  const asking = handoffs.find(asksOwner);
  if (asking) return firstLine(asking.question ?? "") || `T3 Code needs you: ${asking.title}`;
  const unsent = handoffs.find((handoff) => handoff.status === "unsent");
  if (unsent) return firstLine(unsent.summary ?? "") || `Not sent to T3 Code: ${unsent.title}`;
  return undefined;
}

export function taskLine(task: Task): string {
  const bot = task.bot?.name ?? "A bot";
  switch (task.state) {
    case "needs_you":
      return task.waits.approvals + task.waits.questions > 0
        ? waitsText(task.waits.approvals, task.waits.questions)
        : (task.trouble ?? handoffLine(task.code) ?? "");
    case "review":
    case "done":
      return firstLine(task.result ?? task.description);
    case "working": {
      const run = task.code.find(
        (handoff) => handoff.status === "running" || handoff.status === "starting",
      );
      return run ? `T3 Code: ${run.title}` : `${bot} is working on it`;
    }
    case "waiting":
      return `Waiting on ${task.waitingFor ?? "someone"}`;
    case "suggested":
      return task.description || `Suggested by ${bot}`;
    case "todo":
      return firstLine(task.description);
  }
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

export function botLine(bot: BotListEntry): string {
  return bot.approvals + bot.questions > 0
    ? waitsText(bot.approvals, bot.questions)
    : "Replying in its chat";
}

export type InboxTab = "needs_you" | "in_progress";

type InboxGroupKey = InboxState | "snoozed";

export interface InboxGroup {
  key: InboxGroupKey;
  label: string;
  rows: InboxRow[];
}

export type Snoozes = Readonly<Record<string, number>>;

const TAB_OF: Record<InboxState, InboxTab> = {
  needs_you: "needs_you",
  review: "needs_you",
  suggested: "needs_you",
  todo: "needs_you",
  working: "in_progress",
  waiting: "in_progress",
};

const GROUP_LABEL: Record<InboxGroupKey, string> = {
  ...Object.fromEntries(ORDER.map((state) => [state, taskStateLabels[state].label])),
  needs_you: "Blocked on you",
  snoozed: "Snoozed",
} as Record<InboxGroupKey, string>;

const PRIORITY_RANK: Record<Task["priority"], number> = { urgent: 0, high: 1, medium: 2, low: 2 };

const rank = (row: InboxRow) => (row.kind === "task" ? PRIORITY_RANK[row.task.priority] : 2);

function isSnoozed(snoozes: Snoozes, key: string, now: number): boolean {
  return (snoozes[key] ?? 0) > now;
}

export function inboxTabs(
  sections: readonly InboxSection[],
  snoozes: Snoozes,
  now: number,
): Record<InboxTab, InboxGroup[]> {
  const tabs: Record<InboxTab, InboxGroup[]> = { needs_you: [], in_progress: [] };
  const snoozed: InboxRow[] = [];
  for (const section of sections) {
    const tab = TAB_OF[section.state];
    const shown: InboxRow[] = [];
    for (const row of section.rows) {
      if (tab === "needs_you" && isSnoozed(snoozes, row.key, now)) snoozed.push(row);
      else shown.push(row);
    }
    if (shown.length === 0) continue;
    const rows =
      section.state === "todo"
        ? shown
        : shown
            .map((row, at) => ({ row, at }))
            .sort((a, b) => rank(a.row) - rank(b.row) || a.at - b.at)
            .map(({ row }) => row);
    tabs[tab].push({ key: section.state, label: GROUP_LABEL[section.state], rows });
  }
  if (snoozed.length > 0) {
    snoozed.sort((a, b) => (snoozes[a.key] ?? 0) - (snoozes[b.key] ?? 0));
    tabs.in_progress.push({ key: "snoozed", label: GROUP_LABEL.snoozed, rows: snoozed });
  }
  return tabs;
}

export type NextStep = "open" | "done" | "start";

export function nextStep(row: InboxRow): { step: NextStep; label: string } {
  if (row.kind === "task" && row.task.state === "suggested") {
    return { step: "start", label: "Start" };
  }
  if (row.kind === "task" && row.task.state === "review" && row.task.closeProposed) {
    return { step: "done", label: "Mark done" };
  }
  return { step: "open", label: "Open" };
}

export function rowTitle(row: InboxRow): string {
  switch (row.kind) {
    case "task":
      return row.task.title;
    case "bot":
      return row.bot.name;
    case "handoff":
      return row.handoff.title;
    case "t3code_sign_in":
      return "Sign in to T3 Code again";
  }
}

export function rowWho(row: InboxRow): string {
  switch (row.kind) {
    case "task":
      return row.task.bot?.name ?? "You";
    case "bot":
      return "Chat";
    case "handoff":
      return row.handoff.bot.name;
    case "t3code_sign_in":
      return "Settings";
  }
}

export function groupSummary(rows: readonly InboxRow[], limit = 3): string {
  const titles = rows.slice(0, limit).map(rowTitle);
  const more = rows.length - titles.length;
  return more > 0 ? `${titles.join(" · ")} · and ${more} more` : titles.join(" · ");
}

export function snoozeChoices(now: Date): { label: string; until: Date }[] {
  const from = dayjs(now);
  const morning = (days: number) => from.add(days, "day").hour(9).startOf("hour").toDate();
  const untilMonday = (8 - from.day()) % 7 || 7;
  return [
    { label: "In an hour", until: from.add(1, "hour").toDate() },
    ...(from.hour() < 17
      ? [{ label: "This evening", until: from.hour(18).startOf("hour").toDate() }]
      : []),
    { label: "Tomorrow", until: morning(1) },
    { label: "Next week", until: morning(untilMonday) },
  ];
}

export function needsYouCount(sections: readonly InboxSection[]): number {
  return sections.find((section) => section.state === "needs_you")?.rows.length ?? 0;
}
