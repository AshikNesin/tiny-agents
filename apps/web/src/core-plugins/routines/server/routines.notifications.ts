import type { Notification } from "@groot/core/notification/notifier";
import { scrubText } from "@groot/core/notification/scrub";
import { notificationService } from "@groot/core/notification/notification.service";
import { chatPath, SCHEDULED_PATH } from "../../../shared/app-links";
import { routineTroubleAsks } from "../../../shared/task-state";
import {
  eventPicker,
  type PlacedEvent,
} from "../../../server/api/notifications/notifications.slot";

export const ROUTINE_EVENTS = [
  {
    event: "routine.succeeded",
    label: "Schedule messages",
    description: "A quiet push with what a schedule sent you. Runs with nothing new send none.",
    category: "notify",
    defaultEnabled: false,
    order: 60,
  },
  {
    event: "routine.failed",
    label: "Schedule went wrong",
    description: "A schedule failed twice in a row, needs you, or was paused.",
    category: "notify",
    defaultEnabled: true,
    order: 80,
  },
] as const satisfies readonly PlacedEvent[];

const eventOf = eventPicker(ROUTINE_EVENTS);

export interface RoutineRunRef {
  runId: string;
  routineName: string;
  bot: { id: string; name: string };
}

export function routineMessage(run: RoutineRunRef, text?: string | null): Notification {
  const preview = scrubText(text);
  return {
    ...eventOf("routine.succeeded"),
    title: run.routineName,
    message: preview ? `${run.bot.name}: ${preview}` : `${run.bot.name} sent you a message.`,
    path: chatPath(run.bot.id),
    urlTitle: "Open chat",
    priority: -1,
    ttlSeconds: 24 * 60 * 60,
    dedupeKey: `routine:${run.runId}:delivered`,
    botId: run.bot.id,
  };
}

export type RoutineTrouble = "failed" | "needs_you" | "paused";

export function routineTrouble(
  run: RoutineRunRef,
  trouble: RoutineTrouble,
  reason?: string | null,
): Notification {
  const title =
    trouble === "paused"
      ? `⏸️ ${run.routineName} paused`
      : trouble === "needs_you"
        ? `✋ ${run.routineName} needs you`
        : `❌ ${run.routineName} failed`;
  const fallback =
    trouble === "paused"
      ? "It went wrong several runs in a row. Fix what it needs, then resume it."
      : trouble === "needs_you"
        ? "It could not go on without you."
        : "The schedule failed again.";
  return {
    ...eventOf("routine.failed"),
    title,
    message: scrubText(reason) ?? fallback,
    path: SCHEDULED_PATH,
    urlTitle: "Open schedules",
    priority: 0,
    dedupeKey: `routine:${run.runId}:${trouble}`,
    botId: run.bot.id,
  };
}

export type RoutineOutcome =
  | { status: "delivered"; text: string }
  | {
      status: "failed" | "needs_you";
      reason: string;
      streak: number;
      previous: "failed" | "needs_you" | null;
      pausedReason: string | null;
    };

export function notifyRoutineRun(
  run: RoutineRunRef,
  outcome: RoutineOutcome,
  notifier: Pick<typeof notificationService, "notify"> = notificationService,
): void {
  if (outcome.status === "delivered") {
    notifier.notify(routineMessage(run, outcome.text));
    return;
  }
  const asksNow = routineTroubleAsks({
    status: outcome.status,
    streak: outcome.streak,
    paused: outcome.pausedReason !== null,
  });
  const askedBefore =
    outcome.previous !== null &&
    routineTroubleAsks({ status: outcome.previous, streak: outcome.streak - 1, paused: false });
  if (!asksNow || askedBefore) return;
  if (outcome.pausedReason) {
    notifier.notify(routineTrouble(run, "paused", outcome.pausedReason));
    return;
  }
  notifier.notify(routineTrouble(run, outcome.status, outcome.reason));
}
