# Command palette

The ⌘K / Ctrl+K search palette jumps anywhere from anywhere. It opens from the sidebar's Search button or the keyboard, lists Actions (New bot), Bots, Navigation pages, Settings sections, Theme and Account commands, filters as you type, runs the highlighted entry with Enter or a click, and closes on Escape, on a second Ctrl+K, on an outside click, and after running a command.

## Sub-features

- `palette-open` sidebar button `Search` (it shows `⌘K`) or Ctrl+K opens dialog `Command menu` with the combobox `Type a command or search…` (an ellipsis character) focused; groups `Actions`, `Bots`, `Navigation`, `Settings`, `Theme`, `Account`.
- `palette-close` Escape, Ctrl+K again, and a pointer click outside the dialog close it.
- `palette-filter` typing filters the options; nothing matching shows `No results found.`
- `palette-bot` picking a bot (Enter on the highlighted option) opens `/chats/<botId>`.
- `palette-page` picking a page (`Memory`, `Settings`, `Home`, …) navigates there.
- `palette-new-bot` Actions → `New bot` opens the `New bot` dialog.
- `palette-unique` each group and command is listed once, and destinations that aren't configured (Code with no coding agent) are left out.

## How to get to it (user POV)

- App sidebar, top of navigation `Primary`: the button `Search`. Settings and the set-up pages (Skills, Memory, Connections, Vault) have their own sidebar without it. Keyboard: ⌘K on macOS, Ctrl+K elsewhere, on any signed-in page.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A bot of the journey's own to jump to (`setup:` via the API). Start on `/tasks` so the bot jump is a real navigation.

- **Open.** Click `Search`: dialog `Command menu`, input focused, the six group headings, option `<bot>`.
- **Close.** Escape → gone. Ctrl+K → open, Ctrl+K → gone. Open, `page.mouse.click(8, 400)` → gone.
- **Empty.** Fill the input with nonsense: `No results found.`, no options.
- **Bot.** Fill the bot's name: its option is `aria-selected=true`; Enter → URL `/chats/<botId>`, composer `Message <bot>`.
- **Page.** Ctrl+K, type `Memory`, click option `Memory` → `/memory`. Ctrl+K again (Memory has no Search button), type `Settings`, Enter → `/settings/account`.
- **New bot.** Option `New bot` → dialog `New bot`; `Cancel`.
- **Unique.** Reopen; collect group names and option labels: no duplicates (ignoring the ` ✓` / ` theme` suffixes), no `Code`.
- **Proof.** `ta-verify drive $S/journeys/command-palette.mjs` → `command-palette/open`, `no-results`, `navigated`, `new-bot`, `listing`.

## Gotchas

- Regression check for #166 (fixed 2026-11): the shell used to list its built-in `Navigation`, `Theme` and `Account` groups next to the app's own, so every destination appeared twice and `Code` showed with no coding agent configured. The last step asserts one listing and nothing unconfigured.
- Headless Chromium on Linux: use `Control+k`, not `Meta+k`.
- The dialog's accessible name is the screen-reader title `Command menu`, not the input's placeholder.
- `New coding thread` and the Code threads group only appear when a coding agent is configured (not in the baseline); `Log out` in Account is covered by `auth.mjs`'s sign-out path, not run here (it would end the session).
- The outside click must be a real pointer click on the overlay (left of the centred dialog), not a click on the sidebar behind it via a locator.
