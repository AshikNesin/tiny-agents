# Command palette

The ⌘K / Ctrl+K search palette jumps anywhere from anywhere. It opens from the sidebar's Search button or the keyboard, lists Actions (New bot), Bots, Navigation pages, Settings sections, Theme and Account commands, filters as you type, runs the highlighted entry with Enter or a click, and closes on Escape, on a second Ctrl+K, on an outside click, and after running a command.

## Sub-features

- `palette-open` sidebar button `Search` (it shows `⌘K`) or Ctrl+K opens dialog `Command palette` with the combobox `Type a command or search…` (an ellipsis character) focused; groups `Actions`, `Bots`, `Navigation`, `Settings`, `Theme`, `Account`.
- `palette-close` Escape, Ctrl+K again, and a pointer click outside the dialog close it.
- `palette-filter` typing filters the options; when nothing matches, only the three `Quick actions` for the typed words remain (`Hand over`, `Hand over to a specific bot…`, `Add to-do`); a guest sees `No results found.`
- `palette-bot` typing a bot's name puts its row (`<bot>` · `Chat`) first under `Best matches`; Enter opens `/chats/<botId>`.
- `palette-page` picking a page (`Memory`, `Settings`, `Home`, …) navigates there.
- `palette-new-bot` Actions → `New bot` opens the `New bot` dialog.
- `palette-unique` each group and command is listed once.
- `palette-this-chat` on `/chats/<botId>`, two or more typed characters also search that chat's messages (`GET /api/v1/bots/<id>/search?q=`): group `This chat`, one option per message holding every word, newest first, described `You · <time>` or `<bot> · <time>`. Picking one opens `/chats/<botId>?message=<id>`: the chat loads earlier pages until the message is there, scrolls it to the middle, tints it (`data-highlighted`) for two seconds and drops `?message`.

## How to get to it (user POV)

- App sidebar, top of navigation `Primary`: the button `Search`. Settings and the set-up pages (Skills, Memory, Connections, Vault) have their own sidebar without it. Keyboard: ⌘K on macOS, Ctrl+K elsewhere, on any signed-in page.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A bot of the journey's own to jump to (`setup:` via the API). Start on `/tasks` so the bot jump is a real navigation.

- **Open.** Click `Search`: dialog `Command palette`, input focused, the six group headings, option `<bot> Chat`.
- **Close.** Escape → gone. Ctrl+K → open, Ctrl+K → gone. Open, `page.mouse.click(8, 400)` → gone.
- **Empty.** Fill the input with nonsense: only the three options of group `Quick actions`.
- **Bot.** Fill the bot's name: its option is `aria-selected=true`; Enter → URL `/chats/<botId>`, composer `Message <bot>`.
- **Page.** Ctrl+K, type `Memory`, click option `Memory` → `/memory`. Ctrl+K again (Memory has no Search button), type `Settings`, Enter → `/settings/account`.
- **New bot.** Option `New bot` → dialog `New bot`; `Cancel`.
- **Unique.** Reopen; collect group names and option labels: no duplicates (ignoring the ` ✓` / ` theme` suffixes).
- **Proof.** `ta-verify drive $S/journeys/command-palette.mjs` → `command-palette/open`, `no-results`, `navigated`, `new-bot`, `listing`.

## Gotchas

- Regression check for #166 (fixed 2026-11): the shell used to list its built-in `Navigation`, `Theme` and `Account` groups next to the app's own, so every destination appeared twice The last step asserts one listing.
- Headless Chromium on Linux: use `Control+k`, not `Meta+k`.
- The dialog's accessible name is the screen-reader title `Command palette`, not the input's placeholder.
- `Log out` in Account is covered by `auth.mjs`'s sign-out path, not run here (it would end the session).
- The outside click must be a real pointer click on the overlay (left of the centred dialog), not a click on the sidebar behind it via a locator.
