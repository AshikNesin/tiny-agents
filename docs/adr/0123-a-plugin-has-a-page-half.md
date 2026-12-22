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
- **The shell owns two slots** (`apps/web/src/client/lib/web-slots.ts`):
  `LibraryNav`, a link in the library group, and `Pages`, a component with the
  paths it answers. `libraryNav()` in `nav.ts` and `pluginRoutes()` in
  `App.tsx` read them.
- **Skills, memory and connections are the first three**
  (`pages/<feature>/<feature>.web.tsx`). The vault is core, so its link stays
  in `nav.ts`, after the plugins' links.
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
  sockets nothing used. The tool links, settings sections and chat cards get
  slots when a plugin moves onto them.
- **Slots in their own file.** `nav.ts` reads the list, and the list imports
  the plugins that give to the slots, as in ADR 0122.

## Consequences

- Adding a page to a plugin is a `*.web.tsx` file and one line in
  `client/plugins.ts`; `App.tsx` and `nav.ts` do not change.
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
