# Routine schedule

A routine saved in the editor runs by itself when its time comes: nobody presses `Run now` and nobody touches the job queue. One recurring job, `routines-tick`, runs every minute and fires each enabled routine whose next run has passed; a routine's next run, in its own time zone, is its whole schedule. The run is listed under `Recent runs` with the trigger `schedule`, and the bot's reply appears in its chat as the bot's message under the routine's name, live if the chat is open. After a one-time routine has run, its card says `Done · edit to pick a new time` and its switch is off. The owner can also edit an existing routine (including its time zone) and the changes stay after a reload, pause and resume it from the switch on its card, and delete it after confirming.

## Sub-features

- `routine-schedule-tick`: the instance has one schedule `routines-tick` on `* * * * *` (`GET /jobs/schedule`); routines add no jobs of their own.
- `routine-schedule-once` sets a `Once` slot through `Run at`, read as a wall time in the routine's zone (`Read as a wall time in <zone>.`). Before saving, the preview shows `Once, <day>, HH:MM <abbr>` and one time. `Create` stores `schedule: { kind: "once", at: <ISO instant> }`, `tz` and `nextRunAt` = the slot, and the card shows `Next run … HH:MM <abbr>`.
- `routine-schedule-fire`: the tick fires the slot and the run reaches `delivered` with `trigger: "schedule"`, at the slot's exact `scheduledFor` and with output `Echo: …<prompt>`. The routine is now `enabled: false, done: true, nextRunAt: null`.
- `routine-schedule-chat-message`: the routine's name (bold) and the reply arrive over the open chat's stream as the bot's message; the reply's label names the routine's zone (`(<zone>)`). A delivered run gets no `routine-runs` card.
- `routine-schedule-recent`: in `Recent runs`, a list item with the name, `sent you a message`, the `schedule` badge (not `manual`) and the output.
- `routine-edit`: the card's `Edit` opens dialog `Edit schedule` with the stored values. Changing the name, the prompt, the `Time zone` and the schedule (`Daily`, `Time` 07:45, preview `At 07:45 (<zone>)` + three `07:45 <abbr>` times) and pressing `Save` sends `PATCH /routines/<id>` and shows the toast `Schedule saved`; `nextRunAt` moves to the new time.
- `routine-toggle`: switch `Pause <name>` / `Resume <name>` on the card. It sends `PATCH { enabled }`: pausing shows `Paused` and clears `nextRunAt`; resuming shows `Next run …` and sets `nextRunAt` to the next slot.
- `routine-delete`: `Delete` removes the card at once (no dialog) and shows the toast `Deleted` with `<name>` and `Undo`. The DELETE is held for 6 s (sent at once with keepalive if the page closes); `Undo` puts the card back and nothing is sent. After the 6 s, `GET /routines/<id>` returns 404.

## How to get to it (user POV)

- Open Home (`/tasks`) → tab `Scheduled` → `New schedule`, or `Edit` / `Delete` / the switch on a card.
- The result appears in the bot's chat (`/chats/<botId>`) on its own, with no action needed.

## Driving it with ta-verify

Preconditions:

- A baseline run, doctor OK, signed in. Pushover must be `not_configured`; the journey checks this first, because a delivered run pushes to the owner's phone.
- Set up a bot `Sched Bot <stamp>` through the API (it is not what is under test).
- The journey pins the browser's zone to `America/New_York`.

- **Tick.** `GET /jobs/schedule` has `routines-tick` with cron `* * * * *`.
- **Once.** `New schedule` → combobox `Bot` → the bot's option; `Prompt` `scheduled check <stamp>`; `Name` `verify-once-<stamp>`; `Time zone` reads `America/New_York`; tab `Once` (`Read as a wall time in America/New_York.`); `Run at` = the next-but-one minute boundary as New York wall time (60–120 s away). The preview reads `Once, … HH:MM EST` (`EDT` in summer). `Create` → toast `Schedule created`. The API shows `action: "ask"`, `tz` and `timeZone` `America/New_York`, `schedule: { kind: "once", at: "<slot ISO>" }`, `nextRunAt` = the slot and no runs yet; the card shows `Next run … HH:MM EST` and its switch on.
- **Edit.** Setup through the API: a second routine `verify-edit-<stamp>`, enabled, every 60 minutes. Its name (button `Edit <name>`) opens the editor: the dialog shows `before the edit`, tab `Interval` selected, `60`. Set `Name` to `verify-edited-<stamp>`, a new prompt, `Time zone` `Asia/Kolkata`, tab `Daily` → combobox `Time` → `07:45` (preview `Every day at 07:45 IST` and three dated `07:45 IST` runs), then `Save`. The captured PATCH body has `{ botId, name, prompt, tz: "Asia/Kolkata", schedule: { kind: "cron", expr: "45 7 * * *" } }`. After a reload the card shows `<bot> · Every day at 07:45 IST` and `Next run … 07:45 IST`, and the API shows the new values with `nextRunAt` at `02:15Z`. Reopening it shows the saved values (`Asia/Kolkata`, `Daily`, `07:45`).
- **Pause / resume.** Switch `Pause <name>` → the PATCH body is exactly `{ enabled: false }`; `Resume <name>` is unchecked, the card shows `Paused` (also after a reload), the API shows `enabled: false, nextRunAt: null`. Switch `Resume <name>` → it is checked, `Next run … 07:45 IST` is shown, `nextRunAt` is at `02:15Z` again. Then, through the API only: `POST /routines/<id>/pause` and `/resume`, with the card read back after each reload.
- **Delete.** `Delete` → alertdialog → `Delete` → toast. The card is gone and the API returns 404.
- **Scheduled fire.** Open `/chats/<botId>` before the slot (the routine's name is absent), then wait for the paragraph with the routine's name, for up to (time left until the slot) + 150 s. The `Echo: [Routine "…` reply contains `(America/New_York)` and the prompt, not `started it by hand`; there is no `routine-runs` card. `GET /routines/<id>/runs` returns exactly `[schedule:delivered]` at the slot, the routine is `done` with `runCount: 1`. Reload: the message is still there, rendered (no literal `**`). `/tasks?tab=scheduled`: the `Recent runs` item has `sent you a message` + `schedule` and no `manual`; the card shows `Done · edit to pick a new time` and its switch `Resume <name>` is disabled.
- **Proof.** `ta-verify drive $S/journeys/routine-schedule.mjs` → `routine-schedule/once-editor`, `once-armed`, `edit-dialog`, `edited`, `paused`, `deleted`, `chat-message-live`, `chat-message`, `recent-runs`.

## Gotchas

- `Once` has minute resolution and the tick runs on the minute: a one-time slot 1–2 minutes ahead is the quickest scheduled fire the editor can create; the drive spends about 80–110 s waiting for it.
- Without a check URL an interval is at least `MIN_INTERVAL_MINUTES` (`apps/web/src/core-plugins/routines/schedule.ts`), so `Once` is the only clock a drive can wait for.
- A slot later than its grace (`withinGrace`, `apps/web/src/core-plugins/routines/server/routines.schedule.ts`) is recorded `skipped`, not fired: a stopped instance does not catch up.
- The card's switch sends `PATCH /routines/<id> { enabled }`, not `POST /pause|/resume`. The page uses `POST /resume` only through the `Resume` button, which appears only on a routine the app paused itself (`pausedReason`, after 3 troubled runs in a row). Driving that needs three failed runs, so the two endpoints are exercised through the API only.
- Upcoming slots and run rows also mention the routine's name. Scope assertions to one card (anchored on its switch), or filter list items by name plus the status label.
- With the faux model the run only echoes the labelled prompt. Anything a real model would do inside a routine (tools, vault, `NOTHING_NEW`, blocked runs) needs a real provider.
