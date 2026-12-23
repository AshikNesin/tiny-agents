import { Boom } from "@groot/core/errors";
import type { AgentRuntime } from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import { app } from "../../../server/app-root";
import type { SideCaller } from "../../../server/api/bots/side-call";

type TaskWorkRuntime = Pick<
  AgentRuntime,
  | "createConversation"
  | "configure"
  | "submit"
  | "catalog"
  | "setYolo"
  | "listCapabilities"
  | "readChat"
  | "readChatPage"
  | "watchChat"
  | "busyConversations"
  | "pendingApprovals"
  | "pendingQuestions"
  | "decideApproval"
  | "answerQuestions"
  | "dismissQuestions"
  | "abort"
  | "withdraw"
>;

export interface TasksHost {
  runtime: TaskWorkRuntime;
  sideCaller: SideCaller | undefined;
  channel: Pick<Channel, "post">;
}

export function setTasksHost(host: TasksHost | undefined): void {
  app().tasksHost = host;
}

export function tasksHost(): TasksHost {
  const host = app().tasksHost;
  if (!host) throw Boom.unavailable("Tasks are not ready yet. Try again in a moment.");
  return host;
}
