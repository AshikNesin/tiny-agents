# ADR 0123: A plugin has a page half

- Status: **accepted** (amends [0060](0060-a-small-core-and-plugins.md), builds on [0122](0122-a-plugin-gives-to-slots.md))
- Date: 2026-12-22

## Context

ADR 0060 let a feature add its tools, routes and jobs without a core edit, on
the server only. In the web client a feature's page and its link were still
wired by name: `apps/web/src/client/App.tsx` imported each page and listed its
routes, and `apps/web/src/client/components/shell/nav.ts` listed its link. So
a feature with a page was a plugin on the server and core code in the browser.

## Decision

- **A page half is one object from `defineWebPlugin`**
  (`packages/plugin/src/web.ts`): an `id` and a `give` list, the same slots as
  ADR 0122. `checkWebPlugins` refuses a malformed or repeated id.
- **One list.** `webPlugins` in `apps/web/src/client/plugins.ts`. Lint R27
  lets only that file import a `*.web.tsx` module.
- **The shell owns three slots** (`apps/web/src/client/lib/web-slots.ts`):
  `Nav`, a link with the group it belongs to (`primary`, `tools` or
  `library`); `Pages`, a component with the paths it answers; and
  `SettingsSections`, a section of Settings with the card that draws it.
  `nav.ts`, `pluginRoutes()` in `App.tsx` and `ownerSections()` in
  `pages/settings/sections.ts` read them.
- **Seven features use them**: skills, memory, connections, artifacts,
  computer and browser give a link and a page, and self-heal gives a settings
  section. Home, the terminal, the vault and the other settings sections are
  core and stay where they were. Each page half is `web.tsx` in its plugin's
  folder ([0124](0124-a-plugin-is-one-folder.md)).
- **A settings section may name the core section it sits before** (`before`).
  Without it a plugin's section is last. Self-heal uses it, so Settings reads
  in the order it did.
- **`@tiny-agents/plugin/web` imports nothing from `@tiny-agents/agent`.** The
  slot code moved to `packages/plugin/src/slot.ts`, which both entries
  re-export, so the page bundle and its typecheck pull in no server types.

## Why these shapes

- **Two halves, not one object.** A plugin object that held its page would put
  its server code into the browser bundle.
- **The page is a component the plugin makes lazy itself.** Each page stays
  its own chunk, as the `page()` helper in `App.tsx` does for core pages, and
  the list file loads only the small `*.web.tsx` modules.
- **A slot per place, added with its first user.** ADR 0102 removed the
  sockets nothing used. Tool cards, chat cards and composer parts get slots
  when a plugin moves onto them.
- **`before`, not a number.** An order number means reading every plugin to
  place one. Naming the neighbour says what the author means, and the type
  allows only a core section's id.
- **Slots in their own file.** `nav.ts` reads the list, and the list imports
  the plugins that give to the slots, as in ADR 0122.

## Consequences

- Adding a page or a settings section to a plugin is a `*.web.tsx` file and
  one line in `client/plugins.ts`; `App.tsx`, `nav.ts`, `sections.ts` and
  `SettingsPage.tsx` do not change.
- `SettingsSectionId` is the core's sections only, so a typed link to a
  plugin's section is not possible. None exists.
- The layout scan (`.agents/skills/verify-tiny-agents/scripts/layout-probe.mjs`)
  finds its pages by reading source, so it also reads `paths:` in each
  `*.web.tsx`.
- The server's list and the client's list are separate. A page half whose
  server half is switched off still shows its link, as it did before.
- The Android app is unchanged: its screens are written by hand.

## Alternatives considered

- **Load page bundles while the app runs.** Wanted later, so a bot can change
  a plugin live. It needs a build per plugin and shared copies of React; the
  list comes first.
- **Find plugins by file name.** One line per plugin is cheap and searchable.
