# ADR 0132: An owner plugin listens and runs on a timer

- Status: **accepted** (builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md) and [0128](0128-an-owner-plugin-has-a-small-store.md))
- Date: 2026-12-23

## Context

An owner plugin ran only when someone called it: its page, its route or one
of its tools. It could not notice that a message had arrived or that a bot
had answered, and it could not do anything on its own. That rules out most
of what makes a plugin feel like part of the app: logging, digests, watching
for something, syncing in the background.

The shipped plugins already hear the app through `Listeners` in
`packages/plugin/src/index.ts`. Nothing new had to be invented, only passed
on.

## Decision

**`on` passes three of the app's events on.** `OWNER_PLUGIN_EVENTS` in
`owner-plugins.load.ts` is the list. Each listener gets a small, plain
payload and the plugin's store. For a finished turn the payload carries the
text of the bot's reply, so a plugin does not need the app's chat types.

**`every` is the one way to run on a timer.** It names minutes and a
function. The floor is one minute, and a run still going when the next is due
is skipped.

**The plugin builder forwards.** Its `start()` gives the app listeners that
call every running owner plugin (`ownerPluginListeners`). The core learns
nothing about owner plugins.

**A listener watches and cannot interfere.** Its return value is ignored, it
runs after the fact, and a throw is logged and goes no further. The same
holds for a timer.

**The timer is a port.** `OwnerPluginPorts.every` is `setInterval` in the
server and a fake in tests, so a test fires it by hand. A timer stops when
its plugin changes, is switched off, or the server stops.

## Alternatives that lost

- **Let a listener change or block a message.** A broken or hostile plugin
  could then silence every bot. Watching covers the cases asked for.
- **Cron expressions.** More to get wrong for a bot writing the plugin, and
  "every N minutes" plus the store covers a daily job.
- **Use the app's routines for timers.** A routine runs a bot turn with a
  model. A plugin's timer is plain code and should not cost a turn.
- **All of the shipped plugins' events.** The approval and question events
  carry ids that mean nothing without the app's internals. They can be added
  to the list when a plugin needs one.

## Consequences

- A listener sees messages from every chat, a guest's included. It runs in
  the owner's server for the owner, so that is the owner's data to see.
- A failing listener or timer is visible only in the server's log.
- A timer does not survive a restart as state: it starts again from zero
  when the plugin loads, so "every 60 minutes" is not "on the hour".
