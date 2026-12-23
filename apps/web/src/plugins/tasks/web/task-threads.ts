import { useEffect, useMemo } from "react";
import { useStore } from "zustand";
import { taskStreams } from "../contract";
import { taskThreadMessages } from "../../../shared/task-protocol";
import { chatView, newChatSession } from "../../../client/lib/chat-session";
import { subscribeSse } from "../../../client/lib/sse";
import { tasksApi } from "./tasks-api";
import {
  browserPorts,
  createChatSessions,
  type OwnerSubmission,
} from "../../../client/store/chats";
import type { ChatHandle } from "../../../client/store/use-chat";

const noPastChats = () => Promise.reject(new Error("A task's thread has no past chats"));

export const taskThreads = createChatSessions({
  stream: (taskId, { onEvent, onOpen, onDrop }) =>
    subscribeSse(taskStreams.thread, {
      params: { id: taskId },
      onEvent,
      onOpen,
      onDrop,
      onRefused: onDrop,
    }),
  send: (taskId, { requestId, text, attachments, tools, whenBusy }) =>
    tasksApi.reply({
      params: { id: taskId },
      body: {
        requestId,
        text,
        ...(attachments ? { attachments } : {}),
        ...(tools ? { tools } : {}),
        ...(whenBusy ? { whenBusy } : {}),
      },
    }),
  withdraw: (taskId, requestId) => tasksApi.withdraw({ params: { id: taskId, requestId } }),
  abort: (taskId) => tasksApi.stop({ params: { id: taskId } }),
  history: (taskId, before) =>
    tasksApi.threadPage({ params: { id: taskId }, query: { before, limit: 50 } }),
  pastChat: noPastChats,
  pastChatHistory: noPastChats,
  ...browserPorts,
});

const NOT_OPEN = newChatSession();

export function useTaskChat(taskId: string, conversationId: string | null, watching: boolean) {
  useEffect(() => {
    taskThreads.open(taskId, null);
    return () => taskThreads.close(taskId);
  }, [taskId, conversationId]);

  const session = useStore(taskThreads.store, (s) => s.sessions[taskId]) ?? NOT_OPEN;
  const view = useMemo(
    () => chatView({ ...session, messages: taskThreadMessages(session.messages, watching) }),
    [session, watching],
  );
  return useMemo<ChatHandle>(
    () => ({
      ...view,
      send: (submission: OwnerSubmission) => taskThreads.send(taskId, submission),
      stop: () => taskThreads.stop(taskId),
      withdraw: (requestId: string) => taskThreads.withdraw(taskId, requestId),
      loadOlder: () => taskThreads.loadOlder(taskId),
    }),
    [view, taskId],
  );
}
