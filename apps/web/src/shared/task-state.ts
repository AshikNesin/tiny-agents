import type { TaskStatus } from "./machines/task";
import type { StatusLabels } from "./machines/status-label";

const TASK_ORIGINS = ["you", "bot", "suggestion", "schedule", "watch"] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

export const CODE_ENGINES = ["auto", "here", "t3"] as const;
export type CodeEngine = (typeof CODE_ENGINES)[number];

const TASK_STATES = [
  "needs_you",
  "review",
  "working",
  "waiting",
  "suggested",
  "todo",
  "done",
] as const;
export type TaskState = (typeof TASK_STATES)[number];

export interface TaskFacts {
  status: TaskStatus;
  delegated: boolean;
  started: boolean;
  busy: boolean;
  waits: number;
  trouble: string | null;
  waitingFor: string | null;
  result: string | null;
}

export function taskState(facts: TaskFacts): TaskState {
  if (facts.status === "done") return "done";
  if (!facts.delegated) return "todo";
  if (facts.waits > 0 || facts.trouble) return "needs_you";
  if (!facts.started) return "suggested";
  if (facts.busy) return "working";
  if (facts.waitingFor) return "waiting";
  if (facts.result) return "review";
  return "working";
}

export const taskStateLabels: StatusLabels<TaskState> = {
  needs_you: { label: "Needs you", tone: "warning" },
  review: { label: "Ready for review", tone: "success" },
  working: { label: "Working", tone: "info" },
  waiting: { label: "Waiting", tone: "neutral" },
  suggested: { label: "Suggested", tone: "neutral" },
  todo: { label: "To do", tone: "neutral" },
  done: { label: "Done", tone: "success" },
};

const WAITING_LINE = /^\s*WAITING ON:\s*(.+?)\s*$/i;

export const WAITING_MARK = "WAITING ON:";

export const CLOSE_MARK = "READY TO CLOSE";

const CLOSE_LINE = /^\W*ready to close\W*$/i;

export interface SplitReply {
  text: string;
  waitingFor: string | null;
  closeProposed: boolean;
}

export function splitReply(reply: string): SplitReply {
  const lines = reply.trimEnd().split("\n");
  const last = lines.at(-1) ?? "";
  const rest = () => lines.slice(0, -1).join("\n").trim();
  if (lines.length > 1 && CLOSE_LINE.test(last)) {
    return { text: rest(), waitingFor: null, closeProposed: true };
  }
  const match = WAITING_LINE.exec(last);
  if (!match) return { text: reply.trim(), waitingFor: null, closeProposed: false };
  return { text: rest(), waitingFor: match[1] ?? null, closeProposed: false };
}
