# ADR 0088: A task is handed work with its own thread

- Status: **accepted**, the Native worker and the code thread parts are removed by the move to T3 Code only ([Code](../features/code.md)) (amended by [0097](0097-a-task-thread-is-drawn-by-the-chat.md): "Always allow" and vault grants work on a task; amended by 0100, removed in d46b2002: code work goes to T3 Code by default, not only complex work; the Home bot is superseded by [0103](0103-no-fallback-bot-the-owner-picks-a-default.md): no bot is ever created, and unmatched work goes to the owner's default bot; amended by [0117](0117-a-task-thread-streams-and-reports-once.md): a stopped or failed reply is not a result, and not every turn reports to the chat)
- Date: 2026-12-13

## Context

The owner had three places to get work done: a bot's one long chat, the
Code page's threads, and a Tasks page that was a plain to-do list. To
see what needed them they had to look in all three. A request typed into
a bot's chat got mixed into every other topic of that chat, so two jobs
for one bot could not run side by side, and there was no record of what
was handed over, what came back, or what still waited. The owner asked
for one place to hand work over and one list of what needs them.

## Decision

- **A task is the record of one piece of handed work.** The `tasks`
  table keeps the to-do columns and adds the bot that holds the task,
  the task's own conversation, where it came from (`TASK_ORIGINS` in
  `shared/task-state.ts`), the last result, the last trouble and what it
  waits for. A task with no bot and no conversation is a plain to-do.
- **Each handed task runs in its own conversation of its bot.** The
  thread has the bot's prompt, tools and memory, and is apart from the
  bot's main chat, so several tasks run at once. The owner is attended
  there: approvals and questions park the call as in a chat (ADR 0037).
  `ownerAttends` in `bots.owner.ts` says which conversation owners are
  attended.
- **The state shown is computed, never stored.** `taskState` in
  `shared/task-state.ts` is a pure function of the stored facts and the
  runtime's live facts (busy, open approvals and questions). Its order is
  the decision: done, to-do, suggested, needs you, working, waiting,
  ready for review. A stored state would drift from the runtime after a
  restart or a missed event.
- **One box, and a router picks the bot.** `POST /tasks/hand-over` takes
  the text and an optional bot. With no bot, `routeRequest` in
  `tasks.router.ts` asks a small model call which bot's area covers the
  request. When none does, or no model answers, the task goes to the
  owner's default bot, else the bot handed the most work (superseded by
  ADR 0103; the app no longer creates a Home bot). The routing is a guess
  the owner can override by choosing the bot.
- **A bot says who it waits for in its last line.** A reply that ends
  with a line starting with `WAITING_MARK` marks the task as waiting on
  someone other than the owner. `splitWaitingLine` reads it. A tool
  would be firmer, but the frozen tool surface (ADR 0080) makes a new
  built-in tool costly, and a wrong guess here only puts the task under
  "Ready for review" instead of "Waiting".
- **The result is reported to the bot's main chat.** When a turn of a
  task ends with nothing open, `settleTask` posts the result there, so
  the bot's chat stays the bot's memory of what it did.
- **Code a task starts belongs to the task.** A coding run a bot starts
  from a task's thread (the five tools of ADR 0084) is found by the
  conversation its hand-off recorded, so no new link is stored. Its
  finish is delivered into the task's thread (`deliverHandoffFinish`),
  the task counts as working while a run is open, and the task lists its
  runs (`TaskCodeRun`). The task's guidance tells the bot to keep the
  default worker for a small change and to name the worker for complex
  work when one is connected (`complexWorker` in `code.bots.ts`). The bot
  decides which is which; no code measures difficulty.
- **The Tasks page is the inbox.** It lists tasks by state and merges in
  bots whose own chat waits on the owner and Code threads that need
  them (`inboxSections` in `client/lib/task-inbox.ts`). Approvals and
  questions are answered on the task. The server tells open pages to
  reload with a `tasks.changed` event on the one events stream (ADR
  0061).

## Consequences

- A question a bot asks in plain text, without the question tool, shows
  as "Ready for review", not "Needs you".
- An approval answered on a task is approve or deny. "Always allow" and
  vault grants stay in the bot's chat.
- Past-chat search (ADR 0074) does not index task threads yet.
- Phone notifications for a task's waits come with the proactive work
  that follows this ADR.
- The Today, Upcoming and Completed tabs of the old Tasks page are gone.
  To-dos sort by due date under "To do".

## Alternatives considered

- **Tasks as messages in the bot's one chat.** No new table, but one
  chat cannot run two jobs at once and has no per-job state.
- **A stored state column.** Simple to query, but two writers (the
  runtime and the owner) would have to keep it right.
- **Always ask the owner which bot.** Exact, but it puts back the
  choice the one box removes.
