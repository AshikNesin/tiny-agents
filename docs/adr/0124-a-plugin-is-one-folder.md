# ADR 0124: A plugin is one folder

- Status: **accepted** (amends [0060](0060-a-small-core-and-plugins.md), builds on [0123](0123-a-plugin-has-a-page-half.md))
- Date: 2026-12-22

## Context

A plugin's files were filed by kind, not by plugin. Memory had its server code
under `apps/web/src/server/api/memories/`, its page under
`apps/web/src/client/pages/memory/`, its API caller in `client/lib/`, its
queries in `client/queries/` and its wire types in `shared/api/`. Reading,
moving or removing one feature meant visiting five directories, and nothing
said which files in the shared ones belonged to it.

The lint rules that keep server and page code safe are scoped by those same
directories. A file moved out of `apps/web/src/server/` would silently lose
the rules on raw outbound requests (R28), module state (R12) and env reads
(R25), so the layout could not change before the rules did.

## Decision

**A plugin lives in `apps/web/src/core-plugins/<id>/`.**

| Path               | Holds                                                     |
| ------------------ | --------------------------------------------------------- |
| `plugin.ts`        | the server half (`definePlugin`)                          |
| `server/`          | everything only the server half uses                      |
| `web.tsx`          | the page half (`defineWebPlugin`)                         |
| `web/`             | everything only the page half uses                        |
| `contract.ts`      | types and endpoints, for both halves and for outside code |
| `server/public.ts` | the server code that other server code may import         |
| `web/public.ts`    | the page code that other page code may import             |

A folder has a server half, a page half or both. The two lists stay where
they are: `apps/web/src/server/plugins.ts` and `apps/web/src/client/plugins.ts`.

**Every server and client lint rule also covers plugin folders.**
`withPluginFolders` in `scripts/lint/boundaries.ts` copies each rule scoped to
`apps/web/src/server/` onto `plugins/*/{plugin.ts,server/**}` and each rule
scoped to `apps/web/src/client/` onto `plugins/*/{web.tsx,web/**}`. The copy
is derived, so a rule added later covers plugin folders without a second
entry. `tests/server/checks/lint-boundaries.test.ts` runs the fixtures of ten
rules a second time from inside a plugin folder.

**Three things the lint engine cannot say are held by a test.**
`tests/server/checks/plugin-shape.test.ts` fails when a folder has no half,
when a half is missing from its list, when a page half imports server code or
a server half page code, when code outside a folder imports anything but one
of its three doors, and when `web/index.ts` exists, since `./web` would then
mean two files.

**A door is a list, not a place to write code.** `server/public.ts` and
`web/public.ts` hold only `export { name } from "./file"` lines. The chat
composer needs the list of skills and the chat pane needs the artifact panel,
so the core does import these plugins. The door makes that visible: one file
per half says everything the rest of the app uses from a plugin, and anything
not listed can change freely. A door with many lines is a plugin the core
knows too well, and each line is a candidate for a slot.

**All twenty-four plugins moved.** Three things are not plugins and stayed in
the core, because the core cannot run without them: the sandbox host with its
place type and reader (`server/api/sandbox/`), the live router and VNC bridge
(`server/api/live/`) and the live panels (`client/components/live/`). The
`browser` and `computer` plugins shared the live folder and are now a folder
each. `tasks` gained a page half, so `App.tsx` no longer names its pages.

## Alternatives that lost

- **A server folder and a client folder per plugin**
  (`server/plugins/<id>/`, `client/plugins/<id>/`). No lint change at all, but
  a plugin is still two places, and a plugin loaded at run time would need a
  different layout from a built-in one.
- **Turn each plugin into a workspace package.** The cleanest wall, and far
  too heavy: twenty-four `package.json` files, a build order, and every core
  import turned into a published door before the door is designed.
- **A slot for every use.** The core would import no plugin at all, which is
  where a plugin loaded at run time has to be. For the built-in ones it means
  a new slot for each of some sixty imports before a single file can move. The
  doors let the files move now and show which slots are worth adding.
- **Write each rule twice by hand.** Works today and rots tomorrow: the next
  rule added for `server/` would skip plugin folders and nothing would fail.

## Consequences

- A feature is read, moved or deleted as one folder.
- R26 is not copied: its scopes come from `scripts/lint/endpoints.json`, which
  names a moved plugin's new paths directly.
- `tests/server/checks/feature-shape.test.ts` covers only folders left under
  `server/api/`. A moved plugin's unmounted routes file is caught by the dead
  code gate instead, since nothing imports it.
- A plugin's server half still imports core modules by relative path. Giving
  the core one import door is the next decision, not this one.
- `scripts/old-modules.json` had two patterns that scanned only `client/`.
  They now scan plugin folders too. A check that names a source root by path
  has to name `apps/web/src/core-plugins` as well.
- The core still imports plugins through their doors. Replacing those imports
  with slots, one door line at a time, is what remains before a plugin can be
  loaded at run time.
