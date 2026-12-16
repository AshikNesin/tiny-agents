import type { TaskStatus } from "./machines/task";
import type { StatusLabels } from "./machines/status-label";

const TASK_ORIGINS = ["you", "bot", "suggestion", "schedule", "watch"] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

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
