import type { NotificationEventDef } from "@groot/core/notification/notifier";
import { readSlot } from "@tiny-agents/plugin";
import { plugins, type AppPlugin } from "../../plugins";
import { NOTIFICATION_EVENTS } from "./notifications.events";
import { NotificationEvents, type PlacedEvent } from "./notifications.slot";

export function allNotificationEvents(
  list: readonly AppPlugin[] = plugins(),
): NotificationEventDef[] {
  const placed: { from: string; def: PlacedEvent }[] = NOTIFICATION_EVENTS.map((def) => ({
    from: "the core",
    def,
  }));
  for (const given of readSlot(list, NotificationEvents)) {
    for (const def of given.value) {
      const taken = placed.find((one) => one.def.event === def.event);
      if (taken) {
        throw new Error(
          `The plugin "${given.plugin}" defines the notification "${def.event}", which ${taken.from} already defines.`,
        );
      }
      placed.push({ from: `the plugin "${given.plugin}"`, def });
    }
  }
  return placed
    .toSorted((a, b) => a.def.order - b.def.order)
    .map(({ def: { order: _order, ...def } }) => def);
}
