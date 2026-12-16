import { logger } from "@groot/core/logger";
import type { EventsFeedEvent, RoutineRunCard } from "../../../shared/bot-stream";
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
  for (const listener of Array.from(app().botChatListeners.get(botId) ?? [])) {
    try {
      listener(event);
    } catch (error) {
      logger.warn({ error, botId, event: event.type }, "A bot chat listener failed");
    }
  }
}

export function onChatPosted(listener: (conversation: string) => void): () => void {
  const listeners = app().chatPostListeners;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceChatPosted(conversation: string): void {
  for (const listener of Array.from(app().chatPostListeners)) {
    try {
      listener(conversation);
    } catch (error) {
      logger.warn({ error, conversation }, "A chat post listener failed");
    }
  }
}

export type PluginChange = Extract<EventsFeedEvent, { type: `${string}.changed` }>;

export function onPluginChange(listener: (change: PluginChange) => void): () => void {
  const listeners = app().pluginChangeListeners;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announcePluginChange(change: PluginChange): void {
  for (const listener of Array.from(app().pluginChangeListeners)) {
    try {
      listener(change);
    } catch (error) {
      logger.warn({ error, change: change.type }, "A plugin change listener failed");
    }
  }
}

export type RoutineHealth =
  | { state: "trouble"; routineId: string; routineName: string; botId: string; reason: string }
  | { state: "fine" | "deleted"; routineId: string; at: Date };

export function onRoutineHealth(listener: (health: RoutineHealth) => Promise<void>): () => void {
  const listeners = app().routineHealthListeners;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function announceRoutineHealth(health: RoutineHealth): Promise<void> {
  for (const listener of Array.from(app().routineHealthListeners)) {
    await listener(health).catch((error: unknown) =>
      logger.warn({ error, routineId: health.routineId }, "A routine health listener failed"),
    );
  }
}
