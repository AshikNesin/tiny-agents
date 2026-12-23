# ADR 0086: Routines run on a one-minute tick, in their own time zone, and post into the bot's chat

- Status: **accepted** (supersedes the "Routines run on one clock" section of [0031](0031-decisions-from-comments-server-api.md); amends its "Unattended work runs in a fresh conversation of its own" section for routines)
- Date: 2026-12-12

## Context

A routine is a prompt a bot runs on a schedule. Three things made it cost
more, and ask more of the owner, than it had to:

- **Each routine kept a chain of one-shot jobs.** Every fire queued the
  next one and stored its id on the routine (`pending_job_id`). An edit,
  pause or delete had to cancel the right job, and a crash between the
  fire and the re-queue left a routine that never ran again until boot
  re-armed it.
- **Every run was a model turn.** "Drink water at 3pm" paid for a model
  call to repeat a sentence, and a run that watched a page paid for one
  even when the page had not changed.
- **A run's answer stayed in its own conversation.** The bot had to call
  `message_owner` to be heard, so a run either spent a tool call to speak
  or spoke on every run, and the owner learned what happened from a
  push, not from the chat.

Times were IST only (0031), which fits one owner in India and no one else.

The research is in `docs/research-notes/routines/notes/` and the
design in `docs/research-notes/routines/rebuild-design.md`.

## Decision

**One job, `routines-tick`, runs every minute** (`routines.tick.ts`). It
claims each enabled routine whose `next_run_at` has passed by moving the slot
with a guarded update (`moveSlot`), so two ticks never fire the same
occurrence, and the unique `(routine_id, scheduled_for)` run row is the
second guard. `next_run_at` is the whole schedule state: there is no job to
cancel, and a routine whose slot is in the past simply fires at the next
tick. An occurrence more than its grace late (half the period, 5 to 120
minutes) is recorded `skipped` instead of fired, so a server that was down
for a day does not send a day of stale digests.

**A routine says or asks** (`routines.fire.ts`). `say` posts the prompt
into the bot's chat with no model call. `ask` starts a fresh unattended
conversation on the run's token budget, as 0031 records, and its final
reply is posted into the bot's main chat as the bot's message. A reply of
exactly `NOTHING_NEW` posts nothing and records the run `quiet`. The run
needs no tool to be heard, and silence costs one word.

**A routine can watch a URL** (`routines.check.ts`). With a check URL the
tick fetches it first (ETag, Last-Modified, else a hash of the body) and
starts no run when nothing changed, so a 5-minute watcher costs a fetch,
not a model call. That is also why the floor is 5 minutes with a check and
one hour without.

**Each routine has its own time zone** (`tz`). A routine without one uses
the owner's default, then `Asia/Kolkata`. Cron and once times are wall-clock
times in that zone, computed by croner, so 09:00 stays 09:00 across a
daylight-saving change. Existing routines were given `Asia/Kolkata` by
migration 0052, so nothing that ran before moves.

**A run is one row with one status**: `running`, `delivered`, `quiet`,
`skipped`, `needs_you`, `failed` or `cancelled`
(`shared/machines/routine-run.ts`). An occurrence that comes while a run is
still `running` is recorded `skipped`; three troubled runs in a row pause
the routine. The owner gets one push when trouble starts and one when it
pauses the routine, not one per run.

**Created from a chat, an `ask` routine runs once as a test.** The test
records the tools the run used, and later runs may use only those tools
(plus reporting and progress), so a routine cannot reach further than it
did while the owner watched. A test that fails deletes the routine and says
why in the chat.

**The plugin socket gained two verbs** (`packages/plugin`): `Channel.post`
writes a message into a bot's chat without a turn, and
`Channel.startUnattended` starts a fresh conversation on a budget. Both are
general: routines are their first caller, not their only one.

## Consequences

- `routines.arming.ts` and `routines.jobs.ts` are gone, with
  `routines.pending_job_id`, `routines.conversation_id`,
  `routine_runs.submitted_at` and `routine_runs.messages` (migration 0051).
  Pending `routine-fire` jobs are deleted; old run statuses map to the new
  ones, and the legacy (Prisma) copy maps them the same way.
- A routine's runs no longer share a conversation. Which conversation a run
  used is on its run row, and the bot-delete release and the conversation
  owner lookup read it there.
- The `webhook` schedule is now `manual`. A webhook can be added to any
  routine; a manual routine has no clock and runs only by hand or by its
  webhook.
- A post sends `chat.posted` on the events feed (`bots.routes.ts`) to viewers
  who follow that chat, so an open sidebar shows the bot unread without a
  reload. A post starts no turn, so it sends no `activity` event, and faking
  one would run the turn-end steps on a chat that took no turn.
- The Android app shows the new statuses; its wire fixtures were
  regenerated.
