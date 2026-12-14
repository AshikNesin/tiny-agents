import type { ChatMessage, OwnerAnswer, OwnerQuestion } from "@tiny-agents/agent";
import type { Jsonified } from "../json";
import type { TaskStatus } from "../machines/task";
import type { DismissReason } from "../checkin";
import type { CodeEngine, TaskOrigin, TaskState } from "../task-state";
import type { Deleted } from "./common";
import { endpoint } from "./endpoint";

export type TaskPriority = "low" | "medium" | "high" | "urgent";

export interface TaskData {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  bot: TaskBotRef | null;
  conversationId: string | null;
  origin: TaskOrigin;
  state: TaskState;
  result: string | null;
  trouble: string | null;
  waitingFor: string | null;
  closeProposed: boolean;
  codeEngine: CodeEngine;
  waits: { approvals: number; questions: number };
  code: TaskCodeRun[];
}

export interface TaskCodeRun {
  threadId: string;
  title: string;
  running: boolean;
  attention: string | null;
}

export interface TaskMoveBody {
  botId: string;
}

export interface TaskBotRef {
  id: string;
  name: string;
}

export type Task = Jsonified<TaskData>;

export interface TaskHandOverBody {
  text: string;
  botId?: string;
  watch?: boolean;
}

export interface TaskHandOverData {
  task: TaskData;
  routed: "chosen" | "matched" | "fallback";
  alternative: TaskBotRef | null;
}

export interface TaskDismissBody {
  reason?: DismissReason;
}

export type TaskHandOver = Jsonified<TaskHandOverData>;

export type WatchPrompt = { kind: "look" } | { kind: "hook"; body: string };

export type TaskThreadMessage = ChatMessage & {
  role: "user" | "assistant";
  failed: boolean;
  tools: string[];
  watch?: WatchPrompt;
};

export type TaskWait =
  | { kind: "approval"; taskId: number; tool: string; preview: string }
  | { kind: "question"; taskId: number; questions: OwnerQuestion[] };

export interface TaskThread {
  messages: TaskThreadMessage[];
  waits: TaskWait[];
  busy: boolean;
}

export interface TaskReplyBody {
  text: string;
  attachments?: string[];
  tools?: string[];
  whenBusy?: "steer" | "followUp";
}

export interface TaskApprovalBody {
  decision: "approved" | "denied";
  alwaysAllow?: string;
  everyBot?: boolean;
  grant?: boolean;
}

export interface TaskAnswerBody {
  answers?: OwnerAnswer[];
  dismissed?: true;
}

export interface TaskUpdateBody {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueAt?: string | null;
  codeEngine?: CodeEngine;
}

export type TaskCreateBody = Omit<TaskUpdateBody, "codeEngine"> & { title: string };

export interface TaskHookData {
  url: string;
  madeAt: Date;
}

export type TaskHookMade = Jsonified<TaskHookData>;

export interface TaskHookStateData {
  exists: boolean;
  madeAt: Date | null;
}

export type TaskHookState = Jsonified<TaskHookStateData>;

export interface WatchHookAccepted {
  fired: boolean;
}

export const watchHook = endpoint<WatchHookAccepted>()("post", "/watches/hooks/:token");

export const taskEndpoints = {
  list: endpoint<Task[]>()("get", "/tasks"),
  create: endpoint<Task, TaskCreateBody>()("post", "/tasks"),
  update: endpoint<Task, TaskUpdateBody>()("patch", "/tasks/:id"),
  remove: endpoint<Deleted>()("delete", "/tasks/:id"),
  handOver: endpoint<TaskHandOver, TaskHandOverBody>()("post", "/tasks/hand-over"),
  thread: endpoint<TaskThread>()("get", "/tasks/:id/thread"),
  reply: endpoint<Task, TaskReplyBody>()("post", "/tasks/:id/reply"),
  stop: endpoint<{ stopped: true }>()("post", "/tasks/:id/stop"),
  start: endpoint<Task>()("post", "/tasks/:id/start"),
  dismiss: endpoint<Deleted, TaskDismissBody>()("post", "/tasks/:id/dismiss"),
  move: endpoint<Task, TaskMoveBody>()("post", "/tasks/:id/move"),
  decide: endpoint<{ decided: TaskApprovalBody["decision"] }, TaskApprovalBody>()(
    "post",
    "/tasks/:id/approvals/:taskId",
  ),
  answer: endpoint<{ answered: true } | { dismissed: true }, TaskAnswerBody>()(
    "post",
    "/tasks/:id/questions/:taskId",
  ),
  hookState: endpoint<TaskHookState>()("get", "/tasks/:id/hook"),
  hook: endpoint<TaskHookMade>()("post", "/tasks/:id/hook"),
};
