import { asksOwner, type CodeHandoffData } from "../core-plugins/t3code/contract";
import type { HandoffStatus } from "./machines/handoff";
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

export interface StatedTask {
  status: TaskStatus;
  assigned: boolean;
  conversationId: string | null;
  waits: { approvals: number; questions: number };
  code: readonly Pick<CodeHandoffData, "status" | "dismissed">[];
  trouble: string | null;
  waitingFor: string | null;
  result: string | null;
}

const BUSY_HANDOFF_STATES: readonly HandoffStatus[] = ["starting", "running", "stopping"];

function handoffsNeedingOwner(code: StatedTask["code"]): number {
  return code.filter(asksOwner).length + (code.at(-1)?.status === "unsent" ? 1 : 0);
}

export function taskState(task: StatedTask, chatBusy: boolean): TaskState {
  const started = task.conversationId !== null;
  const waits = task.waits.approvals + task.waits.questions + handoffsNeedingOwner(task.code);
  if (task.status === "done") return "done";
  if (!task.assigned && !started) return "todo";
  if (waits > 0 || task.trouble) return "needs_you";
  if (!started) return "suggested";
  if (chatBusy || task.code.some((handoff) => BUSY_HANDOFF_STATES.includes(handoff.status))) {
    return "working";
  }
  if (task.waitingFor) return "waiting";
  if (task.result) return "review";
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
