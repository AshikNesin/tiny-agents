# ADR 0122: A plugin gives to slots, and a slot's owner reads it

- Status: **accepted** (amends [0060](0060-a-small-core-and-plugins.md) and [0071](0071-where-the-sandbox-runs-is-a-plugin.md))
- Date: 2026-12-22

## Context

ADR 0060 gave a plugin a fixed list of fields, and the app added its own in
`PluginSurface` (`apps/web/src/server/plugins.ts`). Each new kind of thing a
plugin could offer was a new field there: `sandboxPlace` (ADR 0071),
`browserPlace`, `botBrowserPlace`. So the type every plugin is checked against
named sandboxes and browsers, and `plugins.ts` held a reader for each. A plugin
could not let other plugins add to it without a change to that file.

The owner wants every feature to be a plugin, and later wants plugins loaded
while the app runs. Both need a plugin to be able to say "others may add to
this list" on its own.

## Decision

- **A slot is a named, typed list.** `slot<Value>(id)` in
  `packages/plugin/src/index.ts` makes one. A plugin adds to it in its `give`
  field with `Slot.give(value)`, and `readSlot(plugins, slot)` returns what
  each plugin gave, in plugin order, with the giver's id.
- **Whoever needs the list declares the slot and reads it.** `SandboxPlaces`
  is in `apps/web/src/server/api/sandbox/sandbox-place.ts`, and
  `BrowserPlaces` and `BotBrowserPlaces` in
  `apps/web/src/server/api/bots/browser-place.ts`. Their readers
  (`sandboxPlaces`, `browserPlaces`, `botBrowserPlaces`) sit beside them in
  `sandbox-places.ts` and `browser-places.ts` and still refuse two places
  with one id.
- **The three place fields leave `PluginSurface`.** The nine plugins that
  offered a place now give it to its slot. `plugins.ts` keeps one generic
  helper, `distinctGifts`, and names no slot.
- **`give` is optional**, so the contract number stays 1, as in ADR 0062.

## Why these shapes

- **A list, not a new mechanism per feature.** Every socket added since ADR
  0060 was "collect one thing from each plugin that has it". A slot is that
  once.
- **Matched by id, not by object.** `readSlot` compares the slot's id. A
  plugin loaded from its own bundle would hold its own copy of a slot object,
  and the copies must still meet.
- **The slot and its reader are two files.** The reader imports the plugin
  list, and the plugin list imports the plugins that give to the slot. With
  both in one file, a plugin's module would run before the slot it gives to
  exists.
- **Routes, jobs, toolsets and the hooks stay fields.** They work, and the
  core itself reads them. Moving them is churn with no user. A new kind of
  offer is a slot from now on.

## Consequences

- A plugin can open a list to other plugins without a core change: declare a
  slot in its own folder and read it.
- Nothing checks that two slots do not share an id, or that a gift has its
  slot's type when the id was typed by hand. Start a slot's id with its
  owner's name (`sandbox.places`), and give only through `Slot.give`.
- What a plugin offers is now in two places, its fields and its `give` list.

## Alternatives considered

- **Keep adding fields to `PluginSurface`.** Typed and easy to read, but each
  one edits the core for one feature.
- **Move every field to a slot now.** One mechanism, but it rewrites all 24
  plugins and the core's readers at once for no new ability.
- **An event bus.** A slot is read when its owner needs it; nothing here needs
  to be told when something happens.
