import dayjs from "dayjs";
import { isQueued, type Ask } from "../../../shared/task-state";
import { askKey, type OutsideAsk, type Task, type TaskHome } from "../contract";

export type AskItem =
  | { kind: "task"; key: string; ask: Ask<string>; snoozedUntil: string | null; task: Task }
  | {
      kind: "outside";
      key: string;
      ask: Ask<string>;
      snoozedUntil: string | null;
      outside: OutsideAsk;
    };

export interface HomeLists {
  queue: AskItem[];
  later: AskItem[];
  updates: Task[];
  running: Task[];
  ideas: Task[];
  done: Task[];
  todos: Task[];
}

const since = (item: AskItem) => new Date(item.ask.since).getTime();
const newest = (a: Task, b: Task) => b.updatedAt.localeCompare(a.updatedAt);

function dueFirst(a: Task, b: Task): number {
  if (a.dueAt && b.dueAt) return a.dueAt.localeCompare(b.dueAt);
  if (a.dueAt || b.dueAt) return a.dueAt ? -1 : 1;
  return newest(a, b);
}

function askItems(home: TaskHome): AskItem[] {
  const fromTasks = home.tasks.flatMap((task): AskItem[] =>
    task.ask
      ? [
          {
            kind: "task",
            key: askKey.task(task.id),
            ask: task.ask,
            snoozedUntil: task.snoozedUntil,
            task,
          },
        ]
      : [],
  );
  const outside = home.asks.map((item): AskItem => ({
    kind: "outside",
    key: item.key,
    ask: item.ask,
    snoozedUntil: item.snoozedUntil,
    outside: item,
  }));
  return [...fromTasks, ...outside];
}

function botOf(item: AskItem): string | null {
  return item.kind === "task" ? (item.task.bot?.id ?? null) : (item.outside.bot?.id ?? null);
}

export const isIdea = (task: Task) => task.origin === "suggestion" && task.phase === "todo";

const isTodo = (task: Task) =>
  task.phase === "todo" && (task.bot === null || task.origin === "bot");

export function homeLists(home: TaskHome, onlyBot: string | null = null): HomeLists {
  const mine = (bot: string | null) => onlyBot === null || bot === onlyBot;
  const items = askItems(home).filter((item) => mine(botOf(item)));
  const asked = new Set(items.flatMap((item) => (item.kind === "task" ? [item.task.id] : [])));
  const tasks = home.tasks.filter((task) => mine(task.bot?.id ?? null));
  const open = tasks.filter((task) => task.phase !== "done" && !asked.has(task.id));
  return {
    queue: items.filter(isQueued).sort((a, b) => since(a) - since(b)),
    later: items
      .filter((item) => !isQueued(item))
      .sort((a, b) => (a.snoozedUntil ?? "").localeCompare(b.snoozedUntil ?? "")),
    updates: open
      .filter((task) => task.unread || task.phase === "reported")
      .sort((a, b) => Number(b.unread) - Number(a.unread) || newest(a, b)),
    running: open
      .filter(
        (task) =>
          !task.unread &&
          (task.phase === "running" ||
            task.phase === "waiting" ||
            task.phase === "stopped" ||
            task.phase === "failed" ||
            (task.phase === "todo" && !isIdea(task) && !isTodo(task))),
      )
      .sort(newest),
    ideas: open.filter(isIdea).sort(newest),
    done: tasks
      .filter((task) => task.phase === "done")
      .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")),
    todos: tasks.filter(isTodo).sort(dueFirst),
  };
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
  if (task.ask) return task.ask.summary;
  switch (task.phase) {
    case "reported":
    case "done":
      return firstLine(task.result ?? task.description);
    case "running": {
      const run = task.code.find(
        (handoff) => handoff.status === "running" || handoff.status === "starting",
      );
      return run ? `T3 Code: ${run.title}` : `${bot} is working on it`;
    }
    case "waiting":
      if (task.origin === "watch") return firstLine(task.result ?? "") || "Watching";
      if (task.code.some((handoff) => handoff.status === "unsent")) {
        return "Waiting for T3 Code to answer again";
      }
      return `Waiting on ${task.waitingFor ?? "someone"}`;
    case "stopped":
      return task.result ? `Stopped · ${firstLine(task.result)}` : "Stopped. Reply to carry on.";
    case "failed":
      return firstLine(task.trouble ?? "");
    case "todo":
      return isIdea(task) ? task.description || `Suggested by ${bot}` : firstLine(task.description);
  }
}

export function originLine(task: Task): string {
  switch (task.origin) {
    case "suggestion":
      return `Suggested by ${task.bot?.name ?? "a bot"}`;
    case "watch":
      return "A watch you set";
    case "bot":
      return `Added by ${task.bot?.name ?? "a bot"}`;
    case "schedule":
      return "Started by a schedule";
    case "you":
      return "Started by you";
  }
}

export function itemTitle(item: AskItem): string {
  return item.kind === "task" ? item.task.title : item.outside.title;
}

export function itemWho(item: AskItem): string {
  if (item.kind === "task") return item.task.bot?.name ?? "You";
  if (item.outside.kind === "chat") return item.outside.bot.name;
  if (item.outside.kind === "handoff") return item.outside.bot.name;
  return "Settings";
}

export function itemHref(item: AskItem): string | null {
  if (item.kind === "task") return `/tasks/${item.task.id}`;
  if (item.outside.kind === "chat") return `/chats/${item.outside.bot.id}`;
  if (item.outside.kind === "t3code_sign_in") return "/settings/mcp";
  return null;
}

export function groupSummary(titles: readonly string[], limit = 3): string {
  const shown = titles.slice(0, limit);
  const more = titles.length - shown.length;
  return more > 0 ? `${shown.join(" · ")} · and ${more} more` : shown.join(" · ");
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

export function nextWake(home: TaskHome | undefined, now: number): number | null {
  const times = [...(home?.tasks ?? []), ...(home?.asks ?? [])].flatMap((item) =>
    item.snoozedUntil ? [new Date(item.snoozedUntil).getTime() - now] : [],
  );
  return times.length === 0 ? null : Math.max(Math.min(...times), 0);
}
