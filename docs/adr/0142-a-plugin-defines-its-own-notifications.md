# ADR 0142: A plugin defines its own notifications

- Status: **accepted** (builds on [0122](0122-a-plugin-gives-to-slots.md) and [0139](0139-a-feature-is-a-plugin-and-a-service-stays-in-the-core.md))
- Date: 2026-12-23

## Context

Notifications are a core service (ADR 0139): one list of events that Settings
shows, and one place that sends. But the list,
`apps/web/src/server/api/notifications/notifications.events.ts`, also held the
nine events of four plugins (routines, tasks, t3code, self-heal) and the
functions that build their pushes, and `notifications.wiring.ts` held three
functions only those plugins called. So changing what a schedule's push says
meant editing a core file, which ADR 0060 set out to end.

## Decision

**A plugin gives its events to the `NotificationEvents` slot.** The slot is in
`apps/web/src/server/api/notifications/notifications.slot.ts`. A gift is a
list of event definitions, each with an `order`.

**A plugin keeps its events and the functions that build its pushes in its own
folder**, in `server/<name>.notifications.ts`. It sends through
`notificationService.notify`, as before.

**`allNotificationEvents` in `notifications.list.ts` is the one list.** It
joins the core's events and every gift, sorts them by `order`, and leaves
`order` out of what it returns. `startNotifications` defines that list before
it does anything else, and the tests that need the full list call the same
function.

**`order` is the event's place in the Settings list.** The core's events and
the four plugins' events carry the numbers that keep the list as it was (10,
20, 30 and so on, in `notifications.events.ts` and each plugin's file). A new
event takes any number between its neighbours.

**An event name has one owner.** `allNotificationEvents` throws when a plugin
defines an event the core or another plugin already defines. Without this a
plugin could redefine `vault.alert` and take off its lock.

## Why these shapes

- **A slot, not a field on the plugin.** ADR 0122: a new kind of offer is a
  slot. `plugins.ts` does not change.
- **An order number, not plugin order.** Today's list mixes owners:
  `brief.morning` (tasks) sits between two routine events. Reading gifts in
  plugin order would move rows in Settings and change the Android wire
  fixture, which forces a mobile release.
- **The slot, the list and the core's events are three files.** The list
  imports the plugin list, and plugins import the slot (ADR 0122 gives the
  reason).

## Consequences

- The Settings list, `tests/server/golden/traces/notification-settings.json`
  and `mobile/android/app/src/test/resources/wire/get-notifications-settings.json`
  are unchanged.
- A test (`tests/server/api/notifications/notifications.list.test.ts`) fails
  when a file in the core's notifications folder names an event a plugin
  defines.
- Two events with one `order` keep the order they were read in: the core's
  first, then plugins in list order.
- Events are defined once, when notifications start. A built-in plugin that is
  replaced while the app runs (ADR 0136) keeps the events it had until the
  next restart.
- A plugin of the owner's (ADR 0125) is not in the server's plugin list, so it
  cannot give to this slot yet.

## Alternatives considered

- **Each plugin calls `defineEvents` in its `start`.** No slot at all, but
  the order would follow boot order, and a test would have to start every
  plugin to see the full list.
- **Give each event an `after: "<event>"` anchor.** Reads well for one event,
  but a plugin would name another plugin's event to sit after it.
- **Sort by category.** The list today is not grouped by category, so this
  also moves rows.
