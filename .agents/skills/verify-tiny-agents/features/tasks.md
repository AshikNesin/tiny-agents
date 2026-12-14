# Tasks

Home (`/tasks`) keeps the owner's own to-dos beside the work handed to bots: type a to-do in the box and press `Add as my own to-do`, open it to edit notes, status, priority and due date, tick it off (it moves to the Done tab), reopen it, and delete it after confirming.

## Sub-features

- `tasks-tabs` switches `Inbox`, `Scheduled` and `Done` (tablist `Task filters`). Own to-dos sit in the Inbox under `To do`.
- `tasks-quick-add` adds a to-do from the `What do you want done?` box with `Add as my own to-do` (natural language like `tomorrow 5pm !high` is parsed).
- `tasks-edit` edits Title, Notes, Status, Priority and Due in the `Edit task` dialog.
- `tasks-complete` completes a to-do: it leaves the Inbox and shows on Done.
- `tasks-reopen` marks a done to-do not done from the `Done` tab.
- `tasks-delete` deletes from the editor after the `Delete "<title>"?` confirmation.

## How to get to it (user POV)

- Sidebar navigation `Primary` → `Home` (`/tasks`; `/` lands there too).

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. No task titled `Verify task <stamp>`.

- **Open.** Go to `/tasks`. Heading `Home`; tab `Inbox` has `aria-selected=true`.
- **Add.** Fill textbox `What do you want done?` with `Verify task <stamp>`, press `Add as my own to-do`. The region `To do` lists a row button whose name starts with the title; the box empties; `GET /api/v1/tasks` has it with `status: "todo"`, `state: "todo"`, no bot.
- **Edit.** Click the row. Dialog `Edit task`: fill `Notes`, press `Save`. Toast `Task saved`; the row read back has the new `description`.
- **Complete.** Button `Complete "<title>"`. The button is gone from the Inbox; tab `Done` shows `Mark "<title>" as not done`; API `status: "done"`.
- **Reopen.** Press `Mark "<title>" as not done`. API status returns to `todo`.
- **Delete.** Tab `Inbox`, open the row, `Delete` in the dialog, then `Delete` (exact) in alert dialog `Delete "<title>"?`. Row gone; not in the API.
- **Proof.** `ta-verify drive $S/journeys/tasks.mjs` → `tasks/added`, `tasks/completed`, `tasks/deleted`.

## Gotchas

- `Hand over` (the primary button) gives the text to a bot; an own to-do needs `Add as my own to-do`.
- Quick add parses dates and `!priority` out of the text.
- A handed task opens its own page (`/tasks/<id>`); only a plain to-do opens the `Edit task` dialog.
