import { logger } from "@groot/core/logger";
import { notifyEach } from "@tiny-agents/std";
import type { EventsFeedEvent } from "../../shared/bot-stream";
import { app } from "../app-root";

export type PluginChange = Extract<EventsFeedEvent, { type: `${string}.changed` }>;

export function onPluginChange(listener: (change: PluginChange) => void): () => void {
  const listeners = app().pluginChangeListeners;
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announcePluginChange(change: PluginChange): void {
  notifyEach(
    app().pluginChangeListeners,
    (error) => logger.warn({ error, change: change.type }, "A plugin change listener failed"),
    change,
  );
}

export type RoutineHealth =
  | {
      state: "trouble";
      routineId: string;
      routineName: string;
      botId: string;
      reason: string;
      status: "failed" | "needs_you";
      streak: number;
      paused: boolean;
    }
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
