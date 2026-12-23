# ADR 0125: The owner can add plugins at run time

- Status: **accepted** (amends [0060](0060-a-small-core-and-plugins.md), builds on [0123](0123-a-plugin-has-a-page-half.md) and [0124](0124-a-plugin-is-one-folder.md))
- Date: 2026-12-23

## Context

ADR 0060 said plugins are compiled in: the list is code, and adding one means
a new build. That is right for the plugins the app ships. It leaves the owner
no way to add something small of their own, or to have a bot write it, without
forking the repository and rebuilding the image.

A plugin loaded at run time is code running inside the server, with the
server's database, vault and network. So the question is less how to load it
than who decides that it runs.

## Decision

**A folder under `<DATA_DIR>/plugins/` is a plugin of the owner's.** It has a
server half, `plugin.ts`, a page half, `web.tsx`, or both: the same two names
a built-in plugin uses.

**Nothing runs until the owner approves the exact files.**
`scanOwnerPlugins` (`apps/web/src/server/api/owner-plugins/owner-plugins.scan.ts`)
hashes every file in the folder. Settings, Plugins shows the source, and
approving stores that hash. `syncOwnerPlugins` takes the approved hashes as a
required input and loads only a folder whose hash matches. Any edit, by the
owner, a bot or anything else that can write the folder, changes the hash: the
approved version keeps running and the new one waits. An approval names the
hash the owner read, and is refused if the files changed in between.

**The server half is one object with `fetch(request)`.** It is served at
`/api/v1/p/<id>/*`, for the signed-in owner only. It is the web's own
interface, so a plugin needs no import from the core to answer a request. Node
runs the TypeScript directly. The approved files are copied out of the folder
before they are imported, so what runs is what was hashed.

**The page half is compiled on the server and loaded before the app starts.**
esbuild bundles `web.tsx` with three imports left out: `react`,
`react/jsx-runtime` and `@tiny-agents/app`. The browser fills those from the
running app (`apps/web/src/client/lib/owner-web-plugins.ts`), so a plugin uses
the app's own React and gives to the same slots a built-in plugin does: `Nav`,
`Pages` and `SettingsSections`. A page change showed after a reload until
[ADR 0131](0131-a-plugin-a-bot-writes-runs-at-once.md).
Since [ADR 0135](0135-a-built-in-plugin-is-rebuilt-at-run-time.md) a page half may
import every package the app offers, not only these three.

**The built-in plugins stay compiled in.** This adds a second, smaller kind of
plugin. It does not replace the first.

## Alternatives that lost

- **Load whatever is in the folder.** Simplest, and it turns "can write a
  file" into "can run code in the server". A bot with a file tool, or a
  restored backup, would be enough.
- **Approve once per plugin, not per change.** One click fewer, and the
  approval then covers code nobody has read.
- **Give the server half the core's own modules to import.** More powerful,
  and every core module would become an interface that cannot change. The
  door starts empty and gets a name only when a plugin needs it.
- **Compile the page in the browser.** No esbuild in the image, at the cost of
  shipping a compiler to every visitor.
- **Hot-swap pages without a reload.** Lost here; done later, without
  rebuilding the routes, in [ADR 0131](0131-a-plugin-a-bot-writes-runs-at-once.md).

## Consequences

- esbuild is a runtime dependency. It is imported only when a page half is
  compiled, and its helper process is stopped after each compile.
- An owner plugin can answer requests and add pages, and since
  [ADR 0127](0127-an-owner-plugin-can-give-bots-tools.md) give bots tools. It
  cannot yet add jobs or tables, and it cannot import npm packages.
- Settings showed the whole source of a changed plugin at first.
  [ADR 0126](0126-a-bot-can-write-a-plugin-and-the-owner-reads-the-diff.md)
  made it a diff against the approved files.
- A guest gets none of this: the routes refuse anyone but the owner.
- `docs/examples/plugins/hello/` is a working example, and the
  `owner-plugins` journey drives it in a browser.
