# ADR 0117: A task's thread streams, a stopped reply is not a result, and a task reports once

- Status: **accepted** (amends [0088](0088-a-task-is-handed-work-with-its-own-thread.md):
  when a result is reported to the bot's chat; amends
  [0089](0089-home-is-the-landing-page-and-a-task-has-a-page.md): the
  task page streams instead of polling; builds on
  [0097](0097-a-task-thread-is-drawn-by-the-chat.md) and
  [0107](0107-a-steer-gets-its-own-answer.md)); a stop is recorded in `stopped_at` since [0157](0157-home-flags-only-what-waits-on-the-owner.md)
- Date: 2026-12-20

## Context

A task is a row plus its own conversation of the bot. An audit of that
thread against the chat, and against how other open-source agent apps
run side threads, found four kinds of trouble:

- **A stop was recorded as a result.** `settleTask` took whatever the
  last assistant message held. A reply stopped half way became the
  task's result, moved it to review and was posted to the bot's chat as
  a report. A model error did the same with its error text.
- **A lost event left a task working forever.** A start that failed
  after the row was saved kept its conversation id and no trouble, and a
  turn that ended while the server was down was never settled.
- **The task page was slower than the chat.** It reread the whole thread
  every three seconds and showed no tokens. A reply appeared only after
  its request returned. 0089 chose the poll because a second stream was
  "more moving parts".
- **The bot's chat got a report for every turn**, so three replies in a
  thread posted three near-copies, and nothing told the owner on their
  phone that a task had finished or failed.

## Decision

- **The task page uses the chat's session machinery.**
  `createChatSessions` (`client/store/chats.ts`) already takes its
  network calls as ports. `client/store/task-threads.ts` passes the
  task's own: `taskStreams.thread` (`GET /tasks/:id/stream`), reply,
  stop, withdraw and `threadPage`. The page gets the echo, the token
  stream, the outbox and older pages from the same reducer as the chat.
  A reply carries the client's `requestId`, so the echo is matched to
  the saved message. The stream ends when the task moves to another
  conversation, and the page reconnects.
- **Only a finished reply is a result.** `settleTask`
  (`server/api/tasks/tasks.work.ts`) reads the newest message. A stopped
  reply, or an owner message stopped before a reply began
  (`STOPPED_BEFORE_REPLY` in `packages/agent`), goes to `recordStop`: an
  earlier result stays, and a task without one gets `STOPPED_RESULT`.
  An error, or an unanswered message, goes to `recordTrouble`. Neither
  posts a report.
- **Lost starts and settles recover.** A start that throws clears the
  conversation id and records the trouble, so "Try again" starts clean.
  `settleUnsettled` runs when the tasks plugin starts and settles every
  started, idle task that has no result, trouble or wait.
- **A task reports to the bot's chat when it matters.** The first
  result is reported. After that, a turn the app started itself (the
  start, a new look, a check-in; `startedByOwnerReply` in
  `shared/task-protocol.ts` tells them apart by request id) reports,
  and a turn the owner started by replying in the thread does not: the
  owner is reading it there. Marking the task done posts the last
  result once (`reportOnDone`).
- **The phone hears about a task.** `task.failed` is on by default and
  `task.ready` is off by default (`NOTIFICATION_EVENTS`), following the
  rule that only what needs the owner or went wrong pushes unasked.
  Neither is sent while the owner has the task's stream open.
- **Bursts are cheaper.** `listTasks` filters by bot in SQL for
  check-ins, and the client tells task lists of a change at the first
  event of a burst and once after it (`tellTasksChanged` in
  `client/store/bots.ts`).

## Consequences

- No new task state and no new field on the wire: a stop shows as a
  result text, so no Android parser changes. Its wire fixtures gain the
  two notification events and the two new routes.
- `useTaskThread` and `GET /tasks/:id/thread` stay for the card on Home
  that waits in place; the task page no longer uses them.
- The bot's chat holds fewer reports. An owner who replies in a thread
  and never marks the task done sees the later results only in the
  thread and on the task card.
- A task open in one tab silences its pushes for all devices.
- After a restart, a task whose turn was cut off settles as trouble or
  stopped instead of staying "working".

## Alternatives considered

- **A `stopped` task state.** Clearer on the card, but it changes the
  wire the Android app reads, which costs an app release. The result
  text says the same thing.
- **A faster poll.** Still no tokens, and more load than one stream.
- **Report every turn but collapse them in the chat.** It keeps the
  noise and adds a view to hide it.
- **A cap on task turns running at once per bot**, as some other apps
  have. Nothing here has shown the need; it can be added at
  `submitToBot` if it does.
