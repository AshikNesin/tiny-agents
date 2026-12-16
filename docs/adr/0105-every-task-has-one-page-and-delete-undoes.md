# ADR 0105: Every task has one page, and deleting it undoes instead of asking

- Status: **accepted** (amends [0089](0089-home-is-the-landing-page-and-a-task-has-a-page.md): a plain to-do no longer opens in an editor dialog; builds on [0103](0103-no-fallback-bot-the-owner-picks-a-default.md))
- Date: 2026-12-15

## Context

A bot's task showed only its bot and start time: its due date, priority,
title and notes could be seen on Home ("Due Tomorrow · Urgent") but changed
nowhere. A plain to-do opened an editor dialog from Home, yet an empty
`/tasks/:id` from ⌘K or a link. The dialog's due field was a
`datetime-local` input, about eleven keystrokes. Deleting a task asked to
confirm, while the rest of the app had moved to Undo. ⌘K and Home's box
handed work over differently: Home went to the default bot, ⌘K let the
router pick, and only Home's toast offered the runner-up.

## Decision

- **One page for every task.** `/tasks/:id` serves a bot's task and a
  plain to-do alike. `TaskFacts` edits in place: Bot (move, or "Hand to a
  bot" for a to-do), Due, Priority and Notes; the title is renamed by
  clicking it in the header. The `TaskEditor` dialog is gone, and Home's
  rows are links (`<a href>`), so Cmd-click and Copy link work.
- **Due is typed or picked.** The presets Today, Tomorrow, Next week and
  None, or words such as "fri 5pm", read by the quick-add parser
  (`parseDue` in `task-quick-add.ts`), so the box and the page read dates
  the same way. Quick add drops a word left joining the title to a date it
  no longer carries ("Book a table for four on Friday" keeps "Book a table
  for four").
- **A to-do can be handed to a bot.** `moveTask` in `tasks.work.ts` takes
  a task with no bot: it sets the bot, keeps the due date and priority,
  and starts the bot on it.
- **Delete undoes.** The row goes at once and the toast offers Undo. The
  server call waits while the toast shows (`holdDelete` in
  `lib/held-delete.ts`) and goes at once, with `keepalive`, when the page
  closes first. Nothing is stored server-side, so no restore endpoint or
  migration is needed. Delete lives in the page's "⋯" menu.
- **One reopen rule.** Reopening a bot's task returns it to its bot
  (`in_progress`); a to-do goes back to `todo`. `useTaskActions().reopen` applies it
  with a "Reopened" toast and Undo.
- **Leaving a task does not stack history.** Marking done or deleting goes
  back to the Home entry the task was opened from, or replaces the page
  with Home, so Back never returns to the finished task.
- **One hand-over.** Home's box and ⌘K both call `useHandOver`: the
  default bot unless the owner picks another or Auto, and a toast that
  opens the task and offers "Move to" the router's runner-up.
- **⌘K finds by name first.** With a query, rows whose label starts with
  it lead under "Best matches" (`sectionRows` in
  `packages/ui/src/command-menu.tsx`); a bot's row is its bare name with
  the description "Chat", so typing a bot's name and Enter opens its chat.

## Consequences

- A task deleted and not undone is gone once its toast closes; a crash
  before `pagehide` can leave it in place, which errs on keeping data.
- Moving a to-do to a bot cannot be undone by moving it back to "no bot";
  the owner deletes the task or marks it done instead.
