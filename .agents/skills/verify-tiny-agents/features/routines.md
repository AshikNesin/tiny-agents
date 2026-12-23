# Routines

A user schedules a bot to run once, daily, weekly, on an interval, on a cron, or only by hand (`Manual`). Each run either asks the bot (the default: a fresh conversation whose final reply is posted into the bot's chat under the routine's name) or says a fixed text (posted as-is, no model call). Each routine has its own time zone, prefilled with the browser's, and the editor previews the schedule in words and the next three run times in that zone before saving. A routine can be paused, resumed or run immediately. Each run is listed under `Recent runs` with its status (`sent you a message`, `nothing new`, `skipped`, `needs you`, `failed`, …); only a run that failed or needs the owner gets a card in the bot's chat.

## Sub-features

- `routines-editor` picks a bot, `Each run` (`Ask the bot, post its reply` / `Post this text as-is (no model)`), name, prompt, schedule (tabs `Once`, `Daily`, `Weekly`, `Interval`, `Cron`, `Manual`), `Time zone` and an optional check URL (`Only when this changes`), with a sentence + next-3-runs preview in the routine's zone.
- `routines-interval-floor` an interval below the floor is refused (`Interval must be 60 to 1440 minutes; add a check URL to run more often`, `Create` disabled); a check URL lowers the floor. The numbers are `MIN_INTERVAL_MINUTES`, `MIN_CHECKED_INTERVAL_MINUTES` and `MAX_INTERVAL_MINUTES` in `apps/web/src/core-plugins/routines/schedule.ts`.
- `routines-card` shows a routine with `<bot> · <schedule>` and `Paused` when disabled; a manual routine reads `Runs when you start it`; after a failed run `Needs attention` and `The last run went wrong. It pauses after 3 in a row.`
- `routines-run-now` runs immediately (toast `Run started`) and lists a `manual` run under `Recent runs`.
- `routines-chat-message` an `ask` run's reply, or a `say` run's text, appears in the bot's chat as the bot's message: the routine's name in bold, then the text.
- `routines-chat-card` a failed or needs-you run shows in the bot's chat as `data-testid=routine-runs` (`<name> · failed · HH:MM` in the viewer's own zone); opened, `routine-run` with `data-status`, the error and a link `Open schedules`.
- `routines-toggle` pauses/resumes with the switch `Resume <name>` / `Pause <name>`.

## How to get to it (user POV)

- Home (`/tasks`) → tab `Scheduled` (`/tasks?tab=scheduled`; `/routines` redirects there). Button `New schedule`.
- From a bot's chat: a failed run's card links to the Scheduled tab.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. Pushover `not_configured` (the journey checks): a delivered run pushes to the owner's phone.
- Setup (API, not under test): a bot `Routine Bot <stamp>` with the default faux model.
- The journey pins the browser's zone to `America/New_York`, so the editor's prefilled zone is known and differs from the routines' `Asia/Kolkata`.

- **Editor.** `New schedule` → dialog `New schedule`; combobox `Bot` → option with the bot name (the listbox is portalled to page level); combobox `Each run` reads `Ask the bot, post its reply`; fill `Name`, `Prompt`; `Time zone` has `America/New_York`; tabs include `Manual`, no `Webhook`. Tab `Interval`, `Interval minutes` `15` → the floor message and `Create` disabled; `Only when this changes` = a URL → `Every 15 minutes`; cleared again.
- **Preview.** `Interval minutes` `90`, `Time zone` `Asia/Kolkata` → `Every 90 minutes` and three list items `<Ddd>, <DD> <Mon> <YYYY>, HH:MM IST`; `Create` enabled. `Cancel` closes the dialog.
- **Paused card.** Setup: `POST /api/v1/routines` (`interval` 60, `tz: "Asia/Kolkata"`, `enabled: false`); the response has `action: "ask"`. Reload. The row (a list item of `Scheduled work`, anchored on switch `Resume <name>`) shows `Routine Bot <stamp> · Every hour` and `Paused`, and no `Messaged you …` line.
- **Run now.** The row's `Actions for <name>` → `Run now` → toast `Run started`. `GET /api/v1/routines/<id>/runs` polls to exactly `[manual:delivered]`; its output is the faux echo of the labelled run prompt: `Echo: [Routine "<name>", … (Asia/Kolkata). The owner started it by hand.] say the thing`. Under `Recent runs` the item shows `sent you a message`, `manual` and the output.
- **Chat message.** `/chats/<botId>`: a paragraph that is exactly the routine's name (rendered bold, no literal `**`), the `Echo: [Routine "…` paragraph with the prompt, and no `routine-runs` card.
- **Say.** Setup (API): `action: "say"`, `schedule: { kind: "manual" }`, prompt `Drink water <stamp>`. Its card reads `<bot> · Only when run by hand or by its webhook` and `Runs when you start it`. `Run now` → `[manual:delivered]`, output exactly the text, `conversationId: null`. The chat shows the name and the exact text, no `Echo:`.
- **Failed run.** Setup (API): a manual routine with `check: { url: "http://127.0.0.1:9/feed" }` (a private address the check refuses). `Run now` → toast `Not started: The check URL could not be fetched…`; the run is `manual` + `failed` with that error. After a reload the card shows `Needs attention` and `The last run went wrong. It pauses after 3 in a row.`; `Recent runs` shows `failed` and the error.
- **Chat card.** `/chats/<botId>`: exactly one `routine-runs` card, for the failed run: the button contains `failed` and the run's `finishedAt` as `HH:MM` in `America/New_York`. Opened: `routine-run` `data-status=failed`, `run now`, the error, link `Open schedules`.
- **Proof.** `ta-verify drive $S/journeys/routines.mjs` → `routines/editor-preview`, `routines/run-now`, `routines/chat-line`, `routines/say-line`, `routines/failed-card`.

## Gotchas

- Every row has its own switch, a name button `Edit <name>` that opens the editor, an `Actions for <name>` menu (`Run now`, `Edit`, `Delete`) and a status paragraph: always scope to one row, or a leftover routine makes the locator ambiguous.
- Run-time labels (preview, card, `Recent runs`) use the routine's zone with its abbreviation; chat cards and message times use the viewer's zone.
- Chromium reports India's zone as `Asia/Calcutta`, so a browser pinned to `Asia/Kolkata` prefills `Asia/Calcutta`. Type the zone when a journey needs `Asia/Kolkata` exactly.
- Saving an enabled routine from the editor makes it due for the next one-minute `routines-tick`; a fire can race assertions. Create paused (or `manual`) through the API when the editor isn't what's under test.
- The faux model echoes the run prompt, so an `ask` run is always `delivered` here; `quiet` (a reply of exactly `NOTHING_NEW`) and `needs_you` (`report_routine_blocked`) need a real model. A check URL on a private address is the reachable way to a `failed` run.
- `Run now` on a routine whose check fails answers 409 `Not started: …`, yet records the failed run and counts it toward the auto-pause.
