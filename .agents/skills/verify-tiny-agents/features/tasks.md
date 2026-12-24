# Tasks

Home (`/tasks`) keeps the owner's own to-dos beside the work handed to bots: type a to-do in the box and press `Just a to-do`, open it on its page (`/tasks/<id>`, the same page a bot's task has) to edit its title, notes, priority and due date, tick it off (it moves to the Done tab), reopen it, and delete it with Undo on the toast.

## Sub-features

- `tasks-tabs` switches `Needs you`, `In progress`, `Scheduled` and `Done` (tablist `Task filters`). Own to-dos sit on `Needs you` under `To do`; running, waiting and snoozed work sits on `In progress`.
- `tasks-quick-add` adds a to-do from the `What do you want done?` box with `Just a to-do` (natural language like `tomorrow 5pm !high` is parsed).
- `tasks-edit` edits the title (click the heading), `Notes`, `Priority` and `Due` (presets or typed words like `fri 5pm`) on the task's page.
- `tasks-complete` completes a to-do: it leaves `Needs you` and shows on Done.
- `tasks-reopen` marks a done to-do not done from the `Done` tab.
- `tasks-delete` deletes from the page's `More task actions` menu: the task is gone at once, the toast `Deleted` offers `Undo`, and the server delete goes once the toast is gone.

## How to get to it (user POV)

- Sidebar navigation `Primary` → `Home` (`/tasks`; `/` lands there too).

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. No task titled `Verify task <stamp>`.

- **Open.** Go to `/tasks`. Heading `Home`; tab `Needs you` has `aria-selected=true`.
- **Add.** Fill textbox `What do you want done?` with `Verify task <stamp>`, press `Just a to-do`. The region `To do` lists a row link whose name starts with the title; the box empties; `GET /api/v1/tasks` has it with `status: "todo"`, `state: "todo"`, no bot.
- **Edit.** Click the row: its page `/tasks/<id>`. Fill textbox `Notes`, press Ctrl+Enter; the row read back has the new `description`. `Add a due date` → textbox `Due` `tomorrow 5pm`, Enter → button `Due Tomorrow, 5:00 PM, change`; API `dueAt` set. `Back to Home`.
- **Complete.** Button `Complete "<title>"`. The button is gone from `Needs you`; tab `Done` shows `Mark "<title>" as not done`; API `status: "done"`.
- **Reopen.** Press `Mark "<title>" as not done`. API status returns to `todo`.
- **Delete.** Tab `Needs you`, open the row, `More task actions` → `Delete task`. Back on Home with toast `Deleted` and `Undo`; row gone; within the toast's 6 s it is gone from the API.
- **Proof.** `ta-verify drive $S/journeys/tasks.mjs` → `tasks/added`, `tasks/completed`, `tasks/deleted`.

## Gotchas

- `Hand over` (the primary button) gives the text to a bot; an own to-do needs `Just a to-do`.
- Quick add parses dates and `!priority` out of the text.
- Every task, handed or a plain to-do, opens its own page (`/tasks/<id>`); rows are real links, so Cmd-click opens a tab.
