import type {
  ChatMessage,
  ChatPage,
  OwnerAnswer,
  OwnerQuestion,
  QueuedMessage,
} from "@tiny-agents/agent";
import type { Jsonified } from "../../shared/json";
import type { TaskStatus } from "../../shared/machines/task";
import type { DismissReason } from "../../shared/checkin";
import type { Ask, TaskOrigin, TaskPhase } from "../../shared/task-state";
import type { CodeHandoffData } from "../t3code/contract";
import type { ApprovalIntent } from "../../shared/api/bots";
import type { Deleted } from "../../shared/api/common";
import type { BotStreamEvent } from "../../shared/bot-stream";
import { endpoint, stream } from "../../shared/api/endpoint";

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
  phase: TaskPhase;
  ask: Ask | null;
  unread: boolean;
  snoozedUntil: Date | null;
  result: string | null;
  trouble: string | null;
  waitingFor: string | null;
  closeProposed: boolean;
  waits: { approvals: number; questions: number };
  code: CodeHandoffData[];
}

export const askKey = {
  task: (id: string) => `task:${id}`,
  chat: (botId: string) => `chat:${botId}`,
  handoff: (id: string) => `handoff:${id}`,
  signIn: "t3code:sign_in",
} as const;

interface OutsideAskBase {
  key: string;
  title: string;
  ask: Ask;
  snoozedUntil: Date | null;
}

export type OutsideAskData = OutsideAskBase &
  (
    | { kind: "chat"; bot: TaskBotRef }
    | { kind: "handoff"; bot: TaskBotRef; handoff: CodeHandoffData }
    | { kind: "t3code_sign_in"; bot: null }
  );

export type OutsideAsk = Jsonified<OutsideAskData>;

export interface TaskHomeData {
  tasks: TaskData[];
  asks: OutsideAskData[];
  needsYou: number;
}

export type TaskHome = Jsonified<TaskHomeData>;

export interface TaskSnoozeBody {
  key: string;
  until: string | null;
}

export interface TaskSnoozed {
  snoozedUntil: string | null;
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
  routed: "chosen" | "matched" | "default" | "usual";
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
  queued: QueuedMessage[];
}

export interface TaskReplyBody {
  requestId?: string;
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
}

export type TaskCreateBody = TaskUpdateBody & { title: string };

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
  list: endpoint<TaskHome>()("get", "/tasks"),
  snooze: endpoint<TaskSnoozed, TaskSnoozeBody>()("post", "/tasks/snooze"),
  seen: endpoint<Task>()("post", "/tasks/:id/seen"),
  create: endpoint<Task, TaskCreateBody>()("post", "/tasks"),
  update: endpoint<Task, TaskUpdateBody>()("patch", "/tasks/:id"),
  remove: endpoint<Deleted>()("delete", "/tasks/:id"),
  handOver: endpoint<TaskHandOver, TaskHandOverBody>()("post", "/tasks/hand-over"),
  thread: endpoint<TaskThread>()("get", "/tasks/:id/thread"),
  threadPage: endpoint<ChatPage | undefined, undefined, { before: string; limit?: number }>()(
    "get",
    "/tasks/:id/messages",
  ),
  reply: endpoint<Task, TaskReplyBody>()("post", "/tasks/:id/reply"),
  withdraw: endpoint<{ withdrawn: true }>()("delete", "/tasks/:id/messages/:requestId"),
  stop: endpoint<{ stopped: true }>()("post", "/tasks/:id/stop"),
  start: endpoint<Task>()("post", "/tasks/:id/start"),
  dismiss: endpoint<Deleted, TaskDismissBody>()("post", "/tasks/:id/dismiss"),
  move: endpoint<Task, TaskMoveBody>()("post", "/tasks/:id/move"),
  decide: endpoint<{ decided: TaskApprovalBody["decision"] }, TaskApprovalBody>()(
    "post",
    "/tasks/:id/approvals/:taskId",
  ),
  approvalIntent: endpoint<ApprovalIntent>()("get", "/tasks/:id/approvals/:taskId/intent"),
  answer: endpoint<{ answered: true } | { dismissed: true }, TaskAnswerBody>()(
    "post",
    "/tasks/:id/questions/:taskId",
  ),
  hookState: endpoint<TaskHookState>()("get", "/tasks/:id/hook"),
  hook: endpoint<TaskHookMade>()("post", "/tasks/:id/hook"),
};

export const taskStreams = {
  thread: stream<BotStreamEvent>()("/tasks/:id/stream"),
};
