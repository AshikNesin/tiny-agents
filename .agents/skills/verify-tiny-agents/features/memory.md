# Memory

Memory is Markdown pages: USER.md shared across every bot, and per bot a MEMORY.md plus topic pages loaded on demand. The Memory page shows them per bot; the owner edits and saves any page, adds and deletes topic pages, sees each page's revision history and undoes the latest change, searches, and switches learning off per bot.

## Sub-features

- `memory-core` region `<bot> memory` with `Core only` (no topics), a MEMORY.md textbox, `Save` → toast `Saved MEMORY.md`, source line `You · …`.
- `memory-topic` `New topic` → dialog `New topic page` (`Topic name`, `Notes (Markdown)`, path preview `topics/<slug>.md`); `Create` → toast `Created topics/<slug>.md`, the section reads `1 topic`.
- `memory-history` `History for MEMORY.md` → dialog `MEMORY.md history` with `v<n> · You` rows; `Undo latest change` → toast `Reverted MEMORY.md`.
- `memory-search` searchbox `Search memories` across pages; no hit shows `No matching memory pages`.
- `memory-switch` switch `Turn off memory for <bot>` / `Turn on memory for <bot>`; off shows `Off. This bot no longer learns from chats or reads memory.` and disables `Dream`.
- `memory-delete` `Delete topics/<slug>.md` → alert dialog `Delete topics/<slug>.md?` → `Delete`; toast `Deleted topics/<slug>.md`.

## How to get to it (user POV)

- Sidebar account button `Account and navigation` → menu item `Memory` (`/memory`).

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A faux bot (API setup).

- **Open.** Account menu → `Memory`; heading `Memory`, region `Shared memory`; the bot's region reads `Core only`, MEMORY.md empty, switch checked; `GET /memory/pages` has no MEMORY.md for it.
- **Save.** Type into MEMORY.md, `Save` → `Saved MEMORY.md`; `botPages[<id>]` has MEMORY.md with that content, `lastSource: "user"`, `revision: 1`.
- **Topic.** `New topic`, `Create` disabled until filled; name `Tea <stamp>` → `topics/tea-<stamp>.md`; `Create` → `1 topic`; expanding the row shows the notes. Reload keeps both.
- **Undo.** Save a second text, `History for MEMORY.md` lists `v2 · You` and `v1 · You`, `Undo latest change` → the first text is back, in the page and the API.
- **Search.** A matching query keeps the section; `nothing-<stamp>` → `No matching memory pages`; clear restores.
- **Switch.** Turn off → note shown, `Dream` disabled, API `memoryEnabled: false`, still off after reload; turn back on.
- **Delete.** Delete the topic after confirming → toast, row gone, `Core only` again; the API lists no such page; MEMORY.md is untouched.
- **Proof.** `ta-verify drive $S/journeys/memory.mjs` → `added`, `restored`, `searched`, `off`, `deleted`.

## Gotchas

- `GET /memory/pages` answers `{ ownerPages, botPages: { <botId>: [...] }, limits }`.
- A topic row's toggle button is named `<path> <source> · <time>`; its History and Delete buttons also contain the path, so anchor the toggle on `^<path> You`.
- The account button's name is `Account and navigation`, not the user's name.
- Unreachable on the faux model: background capture (faux mode has no side-caller), Dream consolidation (needs a model), a bot writing its own pages with the memory tool (the faux bot never calls it), injection into the prompt (echo replies cannot show it).
