# Memory

Memory is Markdown pages: USER.md shared across every bot, and per bot a MEMORY.md plus topic pages loaded on demand. The Memory page shows them per bot; the owner edits and saves any page, adds and deletes topic pages, sees each page's revision history and undoes the latest change, searches, and switches learning off per bot.

## Sub-features

- `memory-core` region `<bot> memory` with a collapsed MEMORY.md row titled `What <bot> remembers` (`Empty` until saved); the row opens a MEMORY.md textbox, `Save` → toast `Saved MEMORY.md`, and the row then reads `You <time>`.
- `memory-topic` `New topic for <bot>` → dialog `New topic` (`Topic name`, `Notes (Markdown)`, path preview `topics/<slug>.md`); `Create` → toast `Created topics/<slug>.md`, the section reads `1 topic`.
- `memory-history` `History for MEMORY.md` → dialog `History of MEMORY.md` with `v<n> · You` rows; `Undo latest change` → toast `Reverted MEMORY.md`.
- `memory-search` searchbox `Search memories` across pages; no hit shows `No matching memory pages`.
- `memory-switch` switch `Turn off memory for <bot>` / `Turn on memory for <bot>`; off disables `Tidy up`.
- `memory-delete` `Delete topics/<slug>.md` → gone at once; toast `Deleted topics/<slug>.md` with `Undo`.

## How to get to it (user POV)

- Sidebar link `Settings` → link `Memory` in navigation `Settings sections` (`/memory`), or a chat's `<bot> menu` → `Memory` (`/memory?bot=<id>`, scrolled to that bot and never folded into `N bots remember nothing yet`).

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A faux bot (API setup).

- **Open.** The chat's `<bot> menu` → `Memory` → `/memory?bot=<id>`; heading `Memory`, region `Shared memory`; the bot's region has one row, MEMORY.md `Empty`, no topic rows, switch checked; `GET /memory/pages` has no MEMORY.md for it.
- **Save.** Open the row, type into MEMORY.md, `Save` → `Saved MEMORY.md`; `botPages[<id>]` has MEMORY.md with that content, `lastSource: "user"`, `revision: 1`.
- **Topic.** `New topic for <bot>`, `Create` disabled until filled; name `Tea <stamp>` → `topics/tea-<stamp>.md`; `Create` → `1 topic`; expanding the row shows the notes. Reload keeps both (rows collapse again).
- **Undo.** Save a second text, `History for MEMORY.md` lists `v2 · You` and `v1 · You`, `Undo latest change` → the first text is back, in the page and the API.
- **Search.** A matching query keeps the section; `nothing-<stamp>` → `No matching memory pages`; clear restores.
- **Switch.** Turn off → `Tidy up` disabled, API `memoryEnabled: false`, still off after reload; turn back on.
- **Delete.** Delete the topic → it goes at once, toast `Deleted <path>` with `Undo`, no topic rows left; the API lists no such page; MEMORY.md is untouched.
- **Proof.** `ta-verify drive $S/journeys/memory.mjs` → `added`, `restored`, `searched`, `off`, `deleted`.

## Gotchas

- `GET /memory/pages` answers `{ ownerPages, botPages: { <botId>: [...] }, limits }`.
- A topic row's toggle button is named `<path> <source> <time> <count> / <limit>` (`<path> Empty …` before the first save); its History and Delete buttons also contain the path, so anchor the toggle on `^<path> ` (MEMORY.md's toggle starts with `What <bot> remembers`).
- Unreachable on the faux model: background capture (faux mode has no side-caller), Tidy up (needs a model), a bot writing its own pages with the memory tool (the faux bot never calls it), injection into the prompt (echo replies cannot show it).
