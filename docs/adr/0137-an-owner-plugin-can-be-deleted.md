# ADR 0137: An owner plugin can be deleted, with everything it left

- Status: **accepted** (changes [0128](0128-an-owner-plugin-has-a-small-store.md); builds on [0131](0131-a-plugin-a-bot-writes-runs-at-once.md))
- Date: 2026-12-23

## Context

A bot could write and remove files of a plugin but never its folder, so the
best it could do with an unwanted plugin was to empty it into a stub. The
owner had to delete the folder on the server by hand, and the plugin's
approval, store and "Always allow" choices stayed behind for the next plugin
with that name.

## Decision

**One function deletes, for the owner and for a bot.** `deleteOwnerPlugin`
(`apps/web/src/server/api/owner-plugins/owner-plugins.delete.ts`) serves the
button in Settings and the plugin builder's `delete_plugin`.

**It stops the plugin first.** If that throws, nothing is changed and the
error says so. After that the approval goes, then the folder. If the folder
cannot be removed, the plugin is off and still listed, so it can be tried
again. A load that was under way when the folder went is dropped.

**It takes only a plugin the app lists.** The name must be a plugin id with a
real folder directly inside the plugins folder. A folder that is a symbolic
link is refused. A built-in's name is refused, also when the owner has
changes to it: switching those off already brings the shipped version back.

**Everything kept under the name goes too**: the approval, the store, and
every "Always allow" for a tool the plugin gave. A choice of "off" or "ask"
stays, because it can only make a later plugin stricter.

**`delete_plugin` asks every time.** It is owner-only like `write_plugin`, and
`askOnly`, so neither "Always allow" nor auto-review answers for the owner.
Writing can be undone by writing again; deleting cannot.

## Alternatives that lost

- **Keep the store, as switching off does.** Nothing in the app shows it, and
  a later plugin with the same name would read data it did not write.
- **Move the folder to a bin.** It needs its own screen, limits and clean-up.
  Switch off already covers "maybe later".
- **Unlink a linked folder.** The link is the owner's own arrangement on the
  server, and the app never listed or ran it.

## Consequences

- There is no undo besides the app's backup.
- Work the plugin had in progress, such as a request it was answering, runs to
  its end and may still write to the store.
- Deleting revokes an "Always allow" by the start of the tool's name, unless
  another tool that exists now has that name. An allowed tool of a
  switched-off plugin whose name starts the same way asks once more.
