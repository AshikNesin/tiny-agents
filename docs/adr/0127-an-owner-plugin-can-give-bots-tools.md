# ADR 0127: An owner plugin can give bots tools

- Status: **accepted** (builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md), [0126](0126-a-bot-can-write-a-plugin-and-the-owner-reads-the-diff.md) and [0067](0067-owner-only-tools-are-checked-in-the-gate.md))
- Date: 2026-12-23

## Context

An owner plugin could answer web requests and add pages. A bot could write
one (ADR 0126) but could not use it: nothing a run-time plugin did was
reachable from a bot's turn. The bots are the main users of this app, so a
plugin that cannot extend them extends little.

## Decision

**The server half may export a `tools` list beside `fetch`.** Each tool is
`{ name, description, parameters, run(args) }`: a JSON Schema for the
arguments and a function that returns a string or any JSON value. A plugin
needs `fetch`, `tools` or both. `toolsOf`
(`apps/web/src/server/api/owner-plugins/owner-plugins.load.ts`) checks the
shape when the plugin loads, and a malformed tool fails the whole plugin with
a message that names it.

**Bots see one toolkit, `plugin-tools`.** `createPluginToolsToolkit`
(`packages/agent/src/toolkits/plugin-tools.ts`) builds it from the tools of
every running plugin, and `giveToolsToBots` installs it again whenever the
set of running plugins changes. A tool is named `<plugin>_<tool>`, so two
plugins cannot collide. Every bot has the toolkit through the
`plugin-builder` plugin's defaults; it is cataloged, so it costs a bot's
context nothing until the bot looks for a tool.

**The approval rule does not change.** Tool code is in the same hashed files
as the rest of the plugin. A tool exists for bots only while its plugin runs,
and an edit keeps the approved tools until the change is approved.

**A plugin tool is owner-only and asks first.** It runs inside the server
with the server's access, and a bot decides when to call it. So it runs only
in the owner's own turn (ADR 0067), and each call asks the owner in chat
unless the owner has allowed that tool for that bot, as for any other tool.

## Alternatives that lost

- **One toolkit per plugin.** The list of toolkits a bot gets is built in the
  core, so each plugin's toolkit would need a core edit or a new slot. One
  toolkit that is rebuilt needs neither.
- **Let a plugin mark its own tool as safe to run without asking.** The bot
  that wrote the plugin would be the one choosing. The owner allows a tool
  per bot where they want that.
- **Typed schemas through an import from the app.** The server half imports
  nothing from the core (ADR 0125). JSON Schema is plain data, and it is what
  the model is sent anyway.
- **Call tools over the plugin's own `fetch`.** It would work with no new
  field, at the price of a second convention for names, arguments and errors
  on top of HTTP.

## Consequences

- A tool's state in the plugin's module is lost on a restart and when a
  change is approved. [ADR 0128](0128-an-owner-plugin-has-a-small-store.md)
  gives a plugin a store for what must last.
- A tool returns text. It cannot return an image or ask the owner a question.
- `docs/examples/plugins/hello/` gives a `greet` tool, and the
  `owner-plugins` journey has a bot call it in a browser, through the scripted
  model's `/use` command.
