# ADR 0089: Home is the landing page, and a task has a page with its code inline

- Status: **accepted**, the inline code views are removed by the move to T3 Code only ([Code](../features/code.md)) (builds on [0088](0088-a-task-is-handed-work-with-its-own-thread.md); amended by [0097](0097-a-task-thread-is-drawn-by-the-chat.md): the thread is drawn by the chat's transcript and composer; amended by [0117](0117-a-task-thread-streams-and-reports-once.md): the thread streams and is no longer polled; amended by [0105](0105-every-task-has-one-page-and-delete-undoes.md): a plain to-do opens the task page, not an editor dialog)
- Date: 2026-12-13

## Context

ADR 0088 made the task the record of handed work, but the owner still
landed in a bot's chat, a task opened in a dialog, and the code a task
started could only be read in the Code app. Finishing one coding task
meant visiting three screens.

## Decision

- **The owner lands on Home.** `/` goes to the inbox of ADR 0088 (the
  route stays `/tasks`), and the sidebar row is named Home. Guests still
  land in their chats, because Home is not a guest page.
- **A task has a page, `/tasks/:id`.** It shows the task's thread, the
  steps the bot took (the tool names of each reply, `TaskThreadMessage.tools`),
  its approvals and questions, and the reply box. A plain to-do still
  opens in the editor dialog (superseded by
  [0105](0105-every-task-has-one-page-and-delete-undoes.md): every task opens
  on its page).
- **Code is a tab of the task.** Each coding run of the task is a tab
  beside the thread. The tab mounts the Code app's own thread view,
  Changes pane and Pull request pane (`TaskCode`), so there is one
  transcript, one diff view and one pull request view in the app, not a
  copy. Files and the terminal stay in the Code app, one link away.
- **Home can show one bot.** `?bot=<id>` narrows the inbox and the Done
  tab to that bot and hands new requests to it. That is the bot's feed;
  no second list is kept.
- **A working task's thread is polled.** While a turn runs the page
  rereads the thread every few seconds (`useTaskThread`). It does not
  stream tokens.

## Consequences

- The task thread shows finished messages, not text as it is typed. A
  bot's chat still streams.
- An outside worker's run (ADR 0084) has no diff, so its Changes pane is
  empty; its Pull request pane works once the app has published the
  branch.
- The Code app keeps new threads, project settings, reviews, files and
  the terminal.

## Alternatives considered

- **A second, simpler transcript and diff for tasks.** Smaller to load,
  but two renderers of the same data drift apart.
- **Streaming the task thread over the bot's chat stream.** The stream
  is keyed by the bot and its one chat; a second keyed stream per task
  is more moving parts than a poll that runs only while a turn runs.
