import { createStore } from "zustand/vanilla";
import { toast } from "sonner";
import { ApiError } from "@groot/shell/lib/api";
import { botsApi } from "../lib/bots-api";
import { subscribeSse } from "../lib/sse";
import { errorMessage } from "../lib/errors";
import { oldestEntryId } from "../lib/chat-history";
import {
  newChatSession,
  reduceChat,
  type ChatAction,
  type ChatSession,
  type Echo,
} from "../lib/chat-session";
import type { AttachmentRef, BotStreamEvent, ChatPage } from "../lib/chat-types";
import { botStreams, type PastChatView, type SendMessageBody } from "../../shared/api/bots";

export interface OwnerSubmission {
  body: string;
  attachments: AttachmentRef[];
  mentions: string[];
  tools?: string[];
  whenBusy: "steer" | "followUp";
}

export type SettledSend = "sent" | "kept";

export type OwnerSendOutcome = SettledSend | { queued: Promise<SettledSend> };

export interface ChatPorts {
  stream(
    botId: string,
    handlers: {
      onEvent(event: BotStreamEvent): void;
      onOpen(): void;
      onDrop(): void;
    },
  ): { close(): void };
  send(botId: string, body: SendMessageBody): Promise<unknown>;
  withdraw(botId: string, requestId: string): Promise<unknown>;
  abort(botId: string): Promise<unknown>;
  setYolo(botId: string, on: boolean): Promise<{ on: boolean }>;
  history(botId: string, before: string): Promise<ChatPage | undefined>;
  pastChat(botId: string, chatId: string): Promise<PastChatView>;
  pastChatHistory(botId: string, chatId: string, before: string): Promise<ChatPage>;
  isOnline(): boolean;
  whenOnline(listener: () => void): () => void;
  notifyError(message: string): void;
  newId(): string;
  now(): number;
}

export interface ChatSessionsState {
  sessions: Record<string, ChatSession>;
}

export function pastChatKey(botId: string, chatId: string): string {
  return `${botId}/history/${chatId}`;
}

export type PastChatOutcome = "open" | "failed" | "closed";

function messageBody(requestId: string, submission: OwnerSubmission): SendMessageBody {
  const attachments = submission.attachments.map((a) => a.uploadId);
  const tools = submission.tools ?? [];
  return {
    requestId,
    text: submission.body,
    ...(submission.mentions.length ? { mentions: submission.mentions } : {}),
    ...(attachments.length ? { attachments } : {}),
    ...(tools.length ? { tools } : {}),
    whenBusy: submission.whenBusy,
  };
}

function settled(outcome: OwnerSendOutcome): Promise<SettledSend> {
  return typeof outcome === "string" ? Promise.resolve(outcome) : outcome.queued;
}

function unanswered(error: unknown): boolean {
  return !(error instanceof ApiError);
}

export function createChatSessions(ports: ChatPorts) {
  const store = createStore<ChatSessionsState>(() => ({ sessions: {} }));
  const streams = new Map<string, { close(): void }>();
  const pastChats = new Map<string, { botId: string; chatId: string }>();

  const dispatch = (botId: string, action: ChatAction) =>
    store.setState((state) => {
      const session = state.sessions[botId];
      if (!session) return state;
      const next = reduceChat(session, action);
      return next === session ? state : { sessions: { ...state.sessions, [botId]: next } };
    });

  function retryOnceOnline(
    botId: string,
    echo: Echo,
    submission: OwnerSubmission,
  ): Promise<SettledSend> {
    return new Promise<SettledSend>((resolve) => {
      const stop = ports.whenOnline(() => {
        stop();
        dispatch(botId, { type: "echo-retry", requestId: echo.requestId });
        resolve(attempt(botId, echo, submission).then(settled));
      });
    });
  }

  async function attempt(
    botId: string,
    echo: Echo,
    submission: OwnerSubmission,
  ): Promise<OwnerSendOutcome> {
    try {
      await ports.send(botId, messageBody(echo.requestId, submission));
      return "sent";
    } catch (error) {
      if (unanswered(error) && !ports.isOnline()) {
        dispatch(botId, { type: "echo-offline", requestId: echo.requestId });
        return { queued: retryOnceOnline(botId, echo, submission) };
      }
      dispatch(botId, { type: "echo-refused", requestId: echo.requestId });
      ports.notifyError(errorMessage(error, "Failed to send"));
      return "kept";
    }
  }

  return {
    store,

    open(botId: string, unreadFrom: number | null): void {
      if (streams.has(botId)) return;
      store.setState((state) => ({
        sessions: {
          ...state.sessions,
          [botId]: reduceChat(state.sessions[botId] ?? newChatSession(unreadFrom), {
            type: "opened",
          }),
        },
      }));
      streams.set(
        botId,
        ports.stream(botId, {
          onEvent: (event) => dispatch(botId, event),
          onOpen: () => dispatch(botId, { type: "stream-open" }),
          onDrop: () => dispatch(botId, { type: "stream-drop" }),
        }),
      );
    },

    close(botId: string): void {
      streams.get(botId)?.close();
      streams.delete(botId);
      dispatch(botId, { type: "closed" });
    },

    async openPast(botId: string, chatId: string): Promise<PastChatOutcome> {
      const key = pastChatKey(botId, chatId);
      const source = { botId, chatId };
      pastChats.set(key, source);
      store.setState((state) => ({
        sessions: { ...state.sessions, [key]: newChatSession() },
      }));
      try {
        const view = await ports.pastChat(botId, chatId);
        if (pastChats.get(key) !== source) return "closed";
        dispatch(key, { type: "past-chat", view });
        return "open";
      } catch (error) {
        if (pastChats.get(key) !== source) return "closed";
        ports.notifyError(errorMessage(error, "Failed to open the past chat"));
        return "failed";
      }
    },

    drop(key: string): void {
      streams.get(key)?.close();
      streams.delete(key);
      pastChats.delete(key);
      store.setState((state) => {
        if (!state.sessions[key]) return state;
        const sessions = { ...state.sessions };
        delete sessions[key];
        return { sessions };
      });
    },

    send(botId: string, submission: OwnerSubmission): Promise<OwnerSendOutcome> {
      const echo: Echo = {
        requestId: ports.newId(),
        text: submission.body,
        createdAt: ports.now(),
        ...(submission.attachments.length > 0 ? { attachments: submission.attachments } : {}),
        offline: false,
      };
      dispatch(botId, { type: "echo", echo });
      return attempt(botId, echo, submission);
    },

    async stop(botId: string): Promise<void> {
      try {
        await ports.abort(botId);
      } catch (error) {
        ports.notifyError("Failed to stop the reply");
        throw error;
      }
    },

    async withdraw(botId: string, requestId: string): Promise<void> {
      try {
        await ports.withdraw(botId, requestId);
      } catch (error) {
        ports.notifyError(errorMessage(error, "Failed to cancel the message"));
      }
    },

    async setYolo(botId: string, on: boolean): Promise<void> {
      try {
        const result = await ports.setYolo(botId, on);
        dispatch(botId, { type: "yolo", on: result.on });
      } catch (error) {
        ports.notifyError(errorMessage(error, "Could not change YOLO mode"));
      }
    },

    async loadOlder(key: string): Promise<void> {
      const session = store.getState().sessions[key];
      const before = session ? oldestEntryId(session.messages) : undefined;
      if (!session || !session.hasMore || session.loadingOlder || !before) return;
      const past = pastChats.get(key);
      dispatch(key, { type: "older-loading" });
      try {
        const page = past
          ? await ports.pastChatHistory(past.botId, past.chatId, before)
          : await ports.history(key, before);
        dispatch(key, page ? { type: "older-page", before, page } : { type: "older-failed" });
      } catch {
        dispatch(key, { type: "older-failed" });
      }
    },
  };
}

export type ChatSessions = ReturnType<typeof createChatSessions>;

function whenBrowserOnline(listener: () => void): () => void {
  window.addEventListener("online", listener);
  return () => window.removeEventListener("online", listener);
}

export const chatSessions: ChatSessions = createChatSessions({
  stream: (botId, { onEvent, onOpen, onDrop }) =>
    subscribeSse(botStreams.chat, {
      params: { id: botId },
      onEvent,
      onOpen,
      onDrop,
      onRefused: onDrop,
    }),
  send: (botId, body) => botsApi.send({ params: { id: botId }, body }),
  withdraw: (botId, requestId) => botsApi.withdraw({ params: { id: botId, requestId } }),
  abort: (botId) => botsApi.abort({ params: { id: botId } }),
  setYolo: (botId, on) => botsApi.setYolo({ params: { id: botId }, body: { on } }),
  history: (botId, before) =>
    botsApi.history({ params: { id: botId }, query: { before, limit: 50 } }),
  pastChat: (botId, chatId) => botsApi.pastChat({ params: { id: botId, chatId } }),
  pastChatHistory: (botId, chatId, before) =>
    botsApi.pastChatHistory({ params: { id: botId, chatId }, query: { before, limit: 50 } }),
  isOnline: () => navigator.onLine,
  whenOnline: whenBrowserOnline,
  notifyError: (message) => toast.error(message),
  newId: () => crypto.randomUUID(),
  now: () => Date.now(),
});
