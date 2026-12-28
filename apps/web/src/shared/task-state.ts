import { asksOwner, type HandoffStatus } from "./machines/handoff";
import type { TaskStatus } from "./machines/task";
import type { StatusLabels } from "./machines/status-label";

const TASK_ORIGINS = ["you", "bot", "suggestion", "schedule", "watch"] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

const TASK_PHASES = [
  "todo",
  "running",
  "waiting",
  "reported",
  "stopped",
  "failed",
  "done",
] as const;
export type TaskPhase = (typeof TASK_PHASES)[number];

const ASK_KINDS = ["approve", "answer", "fix", "sign_in", "due"] as const;
export type AskKind = (typeof ASK_KINDS)[number];

export interface Ask<At = Date> {
  kind: AskKind;
  since: At;
  summary: string;
}

export interface WaitFacts {
  approvals: number;
  questions: number;
  since: Date | null;
  first: string | null;
}

export interface HandoffFacts {
  status: HandoffStatus;
  dismissed: boolean;
  title: string;
  question: string | null;
  summary: string | null;
  updatedAt: Date;
  givenUp: boolean;
}

export interface TaskFacts {
  status: TaskStatus;
  botId: string | null;
  conversationId: string | null;
  busy: boolean;
  waits: WaitFacts;
  code: readonly HandoffFacts[];
  trouble: string | null;
  waitingFor: string | null;
  result: string | null;
  stoppedAt: Date | null;
  dueAt: Date | null;
  updatedAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const BUSY_HANDOFF_STATES: readonly HandoffStatus[] = ["starting", "running", "stopping"];

const retrying = (handoff: HandoffFacts) => handoff.status === "unsent" && !handoff.givenUp;

export function taskPhase(task: TaskFacts): TaskPhase {
  if (task.status === "done") return "done";
  if (task.trouble) return "failed";
  if (task.conversationId === null) return "todo";
  const parked = task.waits.approvals + task.waits.questions > 0 || task.code.some(asksOwner);
  if (
    task.busy ||
    parked ||
    task.code.some((handoff) => BUSY_HANDOFF_STATES.includes(handoff.status))
  ) {
    return "running";
  }
  if (task.code.some(retrying)) return "waiting";
  if (task.stoppedAt) return "stopped";
  if (task.waitingFor) return "waiting";
  if (task.result) return "reported";
  return "running";
}

function firstLine(text: string | null): string {
  return (
    (text ?? "")
      .split("\n")
      .find((line) => line.trim())
      ?.trim() ?? ""
  );
}

const plural = (count: number, noun: string) => (count === 1 ? `1 ${noun}` : `${count} ${noun}s`);

export function waitAsk(waits: WaitFacts, fallbackSince: Date): Ask | null {
  const since = waits.since ?? fallbackSince;
  if (waits.approvals > 0) {
    return {
      kind: "approve",
      since,
      summary:
        waits.approvals === 1 && waits.questions === 0 && waits.first
          ? `Approve: ${waits.first}`
          : `${plural(waits.approvals, "approval")} waiting for you`,
    };
  }
  if (waits.questions > 0) {
    return {
      kind: "answer",
      since,
      summary:
        waits.questions === 1 && waits.first
          ? waits.first
          : `${plural(waits.questions, "question")} waiting for you`,
    };
  }
  return null;
}

export function handoffAsk(handoff: HandoffFacts): Ask | null {
  if (asksOwner(handoff)) {
    return {
      kind: "answer",
      since: handoff.updatedAt,
      summary: firstLine(handoff.question) || `T3 Code needs you: ${handoff.title}`,
    };
  }
  if (handoff.status === "unsent" && handoff.givenUp) {
    return {
      kind: "fix",
      since: handoff.updatedAt,
      summary: firstLine(handoff.summary) || `Never sent to T3 Code: ${handoff.title}`,
    };
  }
  return null;
}

export function taskAsk(task: TaskFacts, dayEnds: Date): Ask | null {
  if (task.status === "done") return null;
  const waited = waitAsk(task.waits, task.updatedAt);
  if (waited) return waited;
  const coded = task.code.map(handoffAsk).find((ask) => ask?.kind === "answer");
  if (coded) return coded;
  if (task.trouble) return { kind: "fix", since: task.updatedAt, summary: firstLine(task.trouble) };
  const givenUp = task.code.map(handoffAsk).find((ask) => ask?.kind === "fix");
  if (givenUp) return givenUp;
  if (task.botId === null && task.dueAt && task.dueAt.getTime() <= dayEnds.getTime()) {
    const overdue = task.dueAt.getTime() <= dayEnds.getTime() - DAY_MS;
    return { kind: "due", since: task.dueAt, summary: overdue ? "Overdue" : "Due today" };
  }
  return null;
}

export function chatAsk(waits: WaitFacts, lastActivityAt: Date): Ask | null {
  return waitAsk(waits, lastActivityAt);
}

export function signInAsk(
  status: { ready: boolean; problem: string | null; detail: string | null },
  since: Date,
): Ask | null {
  if (status.ready || status.problem !== "sign_in") return null;
  return {
    kind: "sign_in",
    since,
    summary: status.detail ?? "Sign in to T3 Code again so bots can hand coding work over.",
  };
}

export const ROUTINE_ASKS_AFTER = 2;

export interface RoutineTroubleFacts {
  status: "failed" | "needs_you";
  streak: number;
  paused: boolean;
}

export function routineTroubleAsks(trouble: RoutineTroubleFacts): boolean {
  return trouble.paused || trouble.status === "needs_you" || trouble.streak >= ROUTINE_ASKS_AFTER;
}

export function isQueued(item: { ask: unknown; snoozedUntil: unknown }): boolean {
  return item.ask !== null && item.snoozedUntil === null;
}

export const taskPhaseLabels: StatusLabels<TaskPhase> = {
  todo: { label: "To do", tone: "neutral" },
  running: { label: "Working", tone: "info" },
  waiting: { label: "Waiting", tone: "neutral" },
  reported: { label: "Reported", tone: "success" },
  stopped: { label: "Stopped", tone: "neutral" },
  failed: { label: "Went wrong", tone: "danger" },
  done: { label: "Done", tone: "success" },
};

export const askLabels: StatusLabels<AskKind> = {
  approve: { label: "Needs your approval", tone: "warning" },
  answer: { label: "Needs your answer", tone: "warning" },
  fix: { label: "Needs a fix", tone: "warning" },
  sign_in: { label: "Needs you to sign in", tone: "warning" },
  due: { label: "Due", tone: "warning" },
};
