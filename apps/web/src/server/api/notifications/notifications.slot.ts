import type { Notification, NotificationEventDef } from "@groot/core/notification/notifier";
import { slot } from "@tiny-agents/plugin";

export type PlacedEvent = NotificationEventDef & { order: number };

export const NotificationEvents = slot<readonly PlacedEvent[]>("notifications.events");

export function eventPicker<const Defs extends readonly PlacedEvent[]>(
  defs: Defs,
): (name: Defs[number]["event"]) => Pick<Notification, "event" | "category"> {
  return (name) => {
    const { event, category } = defs.find((def) => def.event === name)!;
    return { event, category };
  };
}
