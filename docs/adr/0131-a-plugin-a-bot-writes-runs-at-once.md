# ADR 0131: A plugin a bot writes runs at once

- Status: **accepted** (changes [0126](0126-a-bot-can-write-a-plugin-and-the-owner-reads-the-diff.md); builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md))
- Date: 2026-12-23

## Context

ADR 0126 made every plugin a bot wrote wait in Settings until the owner had
read a diff and approved it. The owner asked for the opposite: tell a bot what
to build and use it, without a review step and without leaving the chat. A
page a plugin added also needed a browser reload to show.

The risk does not go away. A plugin runs inside the server with the server's
access, and a bot that has read a hostile web page or message can be talked
into writing one.

## Decision

**What a bot writes with `write_plugin` runs as soon as it is saved.** The
plugin builder's store approves the files it just wrote
(`apps/web/src/core-plugins/plugin-builder/server/plugin-builder.store.ts`).
The new files are loaded first (`runIfItLoads`). If they do not parse or do
not load, the bot gets the error and the version before keeps running, also
across a restart.

**The gate is the tool, asked in the chat.** `write_plugin` no longer runs
without asking. The first time, the chat shows the app's ordinary approval
card with what the bot wants to write. "Always allow" there ends the asking
for that bot, or for every bot. That is the same switch every other tool has,
and the owner can take it back in the bot's tool permissions.

**The chat shows the plugin under the step that wrote it.** The card is the
same row as in Settings: status, files, and Switch off. It arrives through a
slot, `ToolCards` in `apps/web/src/client/lib/web-slots.ts`, which lets a page
half give a card for a tool by name.

**Pages show without a reload.** The app asks every few seconds which page
halves run (`useLiveOwnerWebPlugins`), and loads a new or changed one into
the open app. Links, settings sections and the page itself follow.

**A folder the owner copies in still waits for approval.** No bot and no
chat is involved there, so Settings stays the place to read and approve it.

## Alternatives that lost

- **Keep the diff review, but show it in the chat.** Built first, then
  dropped at the owner's word: it is still a review step for every change.
- **Run without any question.** One hostile page could then get code into the
  server on a bot's first try. One click, once, keeps the owner in the loop
  at the moment that matters and is gone afterwards.
- **Rebuild the router when plugins change.** The owner's pages are found by
  one catch-all route that looks them up when it renders, so nothing is
  rebuilt.

## Consequences

- Once the owner has chosen "Always allow", a bot can put code into the
  server with no one reading it. The tool stays owner-only (ADR 0067), so a
  guest's chat and a routine cannot reach it, but the owner's own bots can be
  misled by what they read. Switching `write_plugin` back to "ask" for a bot
  that browses the web is the remedy.
- A plugin that loads but misbehaves replaces the version before it. There is
  no undo beyond asking the bot to write it back.
- An owner's page cannot use route parameters; it reads the address itself.
- The open app asks the server for the list of pages every few seconds.
