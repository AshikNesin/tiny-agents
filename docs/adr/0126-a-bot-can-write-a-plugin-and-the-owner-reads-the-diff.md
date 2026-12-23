# ADR 0126: A bot can write a plugin, and the owner reads the diff

- Status: **accepted**, changed by [0131](0131-a-plugin-a-bot-writes-runs-at-once.md): what a bot writes now runs at once, and the diff is for a folder changed by hand (builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md) and [0067](0067-owner-only-tools-are-checked-in-the-gate.md))
- Date: 2026-12-23

## Context

ADR 0125 lets the owner add a plugin as a folder, and runs it only when its
files match a hash the owner approved. Two things were missing for a bot to do
the writing:

- A bot had no way to put files in that folder.
- Settings showed the whole source of a changed plugin. For a one-line change
  to a long file, the owner had to find the line themselves.

A third gap showed up on the way. The approved version kept running after an
edit only until the server restarted, because an approval stored the hash and
not the files.

## Decision

**Two bot tools, in the `plugin-builder` plugin.** `read_plugin` returns the
rules a plugin follows and each plugin's state, load error and files.
`write_plugin` writes whole files into one plugin's folder and can remove
files. Both are owner-only (ADR 0067), so a guest's turn or a routine cannot
call them. The toolkit is `createPluginBuilderToolkit`
(`packages/agent/src/toolkits/plugin-builder.ts`).

**Writing runs nothing.** `writeOwnerPlugin`
(`apps/web/src/server/api/owner-plugins/owner-plugins.write.ts`) only saves
files. The loader's rule is unchanged: the files run when the owner approves
their hash. So `write_plugin` does not ask in chat first. The approval is the
one in Settings, where the change can be read.

**The write stays inside the plugin's folder.** A path is plain names joined
by `/`, with no dot-first name and no `node_modules`. A folder or path that
holds a symbolic link is refused, and so is a built-in plugin's name. The
size limits are the scanner's.

**A syntax error comes back to the bot.** Each written `.ts` or `.tsx` file is
parsed with esbuild, which runs none of it. The tool call fails with the
error, so the bot can fix it before the owner looks.

**An approval stores the files.** `approveOwnerPlugin` keeps the approved
files beside their hash. That gives two things:

- `syncOwnerPlugins` loads the approved files, not the folder. The approved
  version runs across a restart, whatever the folder holds since.
- Settings shows a changed plugin as a diff against what was approved:
  added, removed and changed files, with the lines near each change
  (`apps/web/src/client/lib/owner-plugin-diff.ts`).

**Every bot has the toolkit.** Its tools are cataloged, so they cost a bot's
context nothing until it looks for them. The owner can switch either tool off
for one bot in that bot's tool permissions.

## Alternatives that lost

- **Ask in chat before each write.** It would be a second approval for one
  change, and the chat card cannot show a diff against the approved version.
- **Let the bot write through its sandbox file tools.** The sandbox is another
  machine. The plugin folder is on the server, and a general file tool with
  access there could write anywhere in the data directory.
- **Compute the diff on the server.** The browser already has both versions
  for the "read its files" view; a second wire shape would say the same thing.
- **A feature switch in Settings.** The switch list is a fixed set in the
  core, the web app and the Android app. The tools are owner-only and run
  nothing, so a switch would guard very little for that cost.
- **Keep approved copies in a folder beside the plugins.** Anything that can
  write the plugins folder could then rewrite what the diff compares against.
  The database row is not in reach of a file write.

## Consequences

- A prompt-injected bot in the owner's own chat can write or overwrite plugin
  files. Nothing of it runs, and the owner sees it as a diff. It can replace a
  change that was waiting.
- An approval row grows from a hash to the plugin's files, at most the
  scanner's size limit per plugin. A row written before this change holds only
  a hash; it keeps working and shows no diff until the next approval.
- A plugin whose folder is removed stops running.
- esbuild runs for one job at a time (`withEsbuild`), because each job stops
  the helper process when it ends.
- The `plugin-builder` journey has a bot write and change a plugin in a
  browser, through the scripted model's `/plugin` command.
