import type { Notification } from "@groot/core/notification/notifier";
import { scrubText } from "@groot/core/notification/scrub";
import { taskPath } from "../../../shared/app-links";
import {
  eventPicker,
  type PlacedEvent,
} from "../../../server/api/notifications/notifications.slot";

export const TASK_EVENTS = [
  {
    event: "brief.morning",
    label: "Morning brief",
    description:
      "One quiet push each morning with what needs you, what finished and what is suggested.",
    category: "notify",
    defaultEnabled: true,
    order: 70,
  },
  {
    event: "task.failed",
    label: "Task went wrong",
    description: "A task a bot was working on hit a problem while its page was closed.",
    category: "notify",
    defaultEnabled: true,
    order: 110,
  },
  {
    event: "task.ready",
    label: "Task ready for review",
    description: "A bot finished a task and it waits for your review, while its page was closed.",
    category: "notify",
    defaultEnabled: false,
    order: 120,
  },
] as const satisfies readonly PlacedEvent[];

const eventOf = eventPicker(TASK_EVENTS);

export function morningBrief(text: string, day: string): Notification {
  return {
    ...eventOf("brief.morning"),
    title: "Morning brief",
    message: text,
    path: "/tasks",
    urlTitle: "Open Home",
    priority: -1,
    ttlSeconds: 12 * 60 * 60,
    dedupeKey: `brief:${day}`,
  };
}

export interface TaskUpdateRef {
  id: string;
  title: string;
  botId: string;
  botName: string;
}

export function taskUpdate(
  task: TaskUpdateRef,
  outcome: { kind: "ready" | "trouble"; text: string; key: string },
): Notification {
  const ready = outcome.kind === "ready";
  return {
    ...eventOf(ready ? "task.ready" : "task.failed"),
    title: ready ? `✅ ${task.botName}: ${task.title}` : `⚠️ ${task.botName}: ${task.title}`,
    message: scrubText(outcome.text) ?? (ready ? "Ready for review." : "It went wrong."),
    path: taskPath(task.id),
    urlTitle: "Open task",
    priority: ready ? -1 : 0,
    dedupeKey: `task:${task.id}:${outcome.kind}:${outcome.key}`,
    botId: task.botId,
  };
}
