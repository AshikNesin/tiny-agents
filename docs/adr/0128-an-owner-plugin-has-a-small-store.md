# ADR 0128: An owner plugin has a small store

- Status: **accepted**, changed by [0138](0138-an-owner-plugin-can-be-deleted.md): deleting a plugin erases its store (builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md) and [0127](0127-an-owner-plugin-can-give-bots-tools.md))
- Date: 2026-12-23

## Context

An owner plugin could keep state only in its own module. That state is lost
when the server restarts and when the owner approves a change, because the
new version is a new module. A tool that adds a bookmark or counts something
is of little use if it forgets on every edit.

The server half imports nothing from the core (ADR 0125), so the store cannot
be an import.

## Decision

**The store is handed in.** `fetch(request, { store })` and
`run(args, { store })` get a second argument. A plugin that does not need it
ignores it.

**It is four calls**: `get(key)`, `set(key, value)`, `delete(key)` and
`list(prefix)`. Values are JSON. `ownerPluginStore`
(`apps/web/src/server/api/owner-plugins/owner-plugins.data.ts`) keeps them in
the app's own key-value table, under the plugin's name, so one plugin cannot
read another's.

**It is small on purpose.** The limits are in that file: a cap on the key's
length, on one value's size and on the number of keys. A call past a limit
throws with a message that says which.

**The data outlives the code.** It stays across restarts, approved changes and
switching the plugin off. It is in the app's database, so it is in the app's
backup.

## Alternatives that lost

- **Let the plugin write files in its folder.** The folder's files are what
  the owner approves by hash. Data written there would change the hash and
  make the plugin wait for approval after every write.
- **A table per plugin, or SQL.** More power than the first plugins need, and
  a schema the app would have to migrate and a bot would have to get right.
- **A global the plugin reads.** It would work without the second argument,
  but nothing would tie a call to the plugin that made it.

## Consequences

- There is no query beyond a key prefix. A plugin that needs to search keeps
  an index of its own under one key, or waits for a real need to widen this.
- Removing a plugin's folder by hand leaves its data. Deleting the plugin in
  the app clears it ([ADR 0138](0138-an-owner-plugin-can-be-deleted.md)).
- The page half has no store of its own. It reaches the data through its
  server half's `fetch`.
