# ADR 0141: A plugin change can be undone

- Status: **accepted** (extends [0131](0131-a-plugin-a-bot-writes-runs-at-once.md))
- Date: 2026-12-23

## Context

A plugin a bot writes runs at once, with no review (ADR 0131), and a bot can
change the app's own plugins the same way (ADR 0135, 0136). The only way back
from a bad change was to switch the plugin off, which drops every change to it,
or to ask the bot to write the old files again from memory.

## Decision

**The app keeps the versions that ran.** When a new version of a plugin starts
running, the version it takes over from is kept. The count is
`MAX_OWNER_PLUGIN_VERSIONS` in `owner-plugins.history.ts`; older ones fall off.

**Undo goes back one version, and that version runs at once.** The files in
the plugin's folder are put back exactly: a file the change added is removed.
Undo again goes back further.

**A change that never ran is discarded first.** If the files on disk failed to
load, undo puts back the version that is running and keeps the history.

**For a built-in, the version before the first change is the shipped one.**
Undoing that change removes the owner's folder for it.

**The owner has a button; a bot has `undo_plugin`.** The button is on the
plugin's row, so it shows in Settings and under the bot's step in the chat.
The tool asks the owner like `write_plugin` does.

## Alternatives that lost

- **Keep every write, also ones that never ran.** Undo would then step onto a
  broken version.
- **A redo.** Undo does not keep what it undid. The bot still has the text in
  the chat and can write it again.
- **Git in the plugins folder.** A second tool to ship and to learn, for a
  list of ten file sets.

## Consequences

- Versions live in the database, in the `kv` table, so a backup carries them.
- Deleting a plugin forgets its versions; a delete still cannot be undone.
- Undo does not bring back what a plugin saved in its store.
