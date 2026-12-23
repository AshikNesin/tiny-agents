# ADR 0135: A built-in plugin is rebuilt at run time from its source

- Status: **accepted** (changes [0125](0125-the-owner-can-add-plugins-at-run-time.md); builds on [0131](0131-a-plugin-a-bot-writes-runs-at-once.md) and [0134](0134-an-owner-page-takes-the-place-of-a-built-in-one.md))
- Date: 2026-12-23

## Context

The owner wants every feature to be a plugin a bot can change while the app
runs, as in Pi Roam. The built-in plugins were compiled into the app, and a
plugin of the owner's could import only `react` and `@tiny-agents/app`. So a
built-in's source could not be compiled at run time: its page code imports
about a hundred of the app's own modules and packages.

## Decision

**The shipped plugins stay compiled in.** The app starts exactly as before.
Nothing is rebuilt unless the owner changed something.

**A folder in the owner's plugins folder named like a built-in holds changes to
it.** Its files are laid over the shipped ones (`laidOver`): a file there
replaces the shipped file of the same path, and removing it brings the shipped
file back. The image already carries the source
(`builtInPluginFiles` reads `apps/web/src/core-plugins/<id>`).

**The merged source is compiled against the running app.** An import that
leaves the plugin's folder is not bundled. `hostKey` names it, by package name
or by its place in the app (`~/client/lib/web-slots`), and the compiled script
asks the browser for those modules before it runs. The browser hands over its
own instances, so a rebuilt plugin shares React, the router, the query cache
and the stores with the rest of the app.

**What the app offers is a generated list.** `pnpm gen:plugin-host` compiles
every built-in page half and writes the modules they import to
`apps/web/src/client/plugin-host.gen.ts`. A test fails when the list is stale.
An import outside the list is refused when the plugin is written, with the
reason.

**A plugin of the owner's gets the same packages.** The narrow door of
ADR 0125 is gone: a page half may import the UI kit, the icon library and the
other packages on the list. Only a built-in's files may import the app's own
modules by path.

**The rebuilt page half takes the shipped one's place** (`webPlugins`).
Switching the plugin off brings the shipped one back.

**This decision covers the page half.**
[ADR 0136](0136-a-built-ins-server-half-is-swapped-while-the-app-runs.md) does
the same for the server half.

## Alternatives that lost

- **Load every built-in at run time, always.** It is what Pi Roam does, but it
  would make every start compile 25 plugins and put a build step between the
  app and its own features. Rebuilding only what changed gives the same
  editing with none of that.
- **Offer every module of the app** with a glob. Every file would become its
  own download. A list of what plugins really import keeps the bundle as it
  was.
- **Copy a built-in into the owner's folder to change it.** The copy would
  miss every later fix to the files the owner never touched.

## Consequences

- The app's first load grew by about 48 kB compressed, because packages on
  the list are no longer trimmed to the parts the app itself uses. Two
  libraries where that cost far more, `lucide-react` and `zod`, are offered as
  a separate copy for plugins instead (`ownCopy`).
- A changed file can break when an upgrade changes the app module it imports.
  It then fails to load, the shipped plugin runs, and Settings says why.
- A changed plugin that drops a page keeps the shipped page at that address
  until the app is reloaded.
- A module a changed built-in newly needs must be on the list, which means a
  new image.
