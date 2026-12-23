import { logger } from "@groot/core/logger";
import { notifyEach } from "@tiny-agents/std";
import type { RoutineRunCard } from "../../../shared/bot-stream";
import { app } from "../../app-root";

export type BotChatEvent =
  | { type: "chat-changed" }
  | { type: "yolo"; on: boolean }
  | { type: "routine-run"; run: RoutineRunCard };

type Listener = (event: BotChatEvent) => void;

export function onBotChatEvent(botId: string, listener: Listener): () => void {
  const listeners = app().botChatListeners;
  let set = listeners.get(botId);
  if (!set) listeners.set(botId, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0 && listeners.get(botId) === set) listeners.delete(botId);
  };
}

export function publishBotChatEvent(botId: string, event: BotChatEvent): void {
  notifyEach(
    app().botChatListeners.get(botId) ?? [],
    (error) => logger.warn({ error, botId, event: event.type }, "A bot chat listener failed"),
    event,
  );
}

export function onChatPosted(listener: (conversation: string) => void): () => void {
  const listeners = app().chatPostListeners;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceChatPosted(conversation: string): void {
  notifyEach(
    app().chatPostListeners,
    (error) => logger.warn({ error, conversation }, "A chat post listener failed"),
    conversation,
  );
}
