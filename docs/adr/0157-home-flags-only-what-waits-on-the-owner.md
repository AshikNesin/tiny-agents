# ADR 0157: Home flags only what stays stopped until the owner acts

- Status: **accepted** (replaces the Home sections of [0091](0091-home-is-the-one-list-of-open-work.md),
  the Needs-you mapping of [0093](0093-answer-on-home-and-the-fourth-level.md),
  the close-after-seen and brief wording of [0094](0094-close-in-one-tap-held-suggestions-and-the-brief.md),
  and when routine trouble opens in [0095](0095-one-unit-of-work.md); amends
  [0092](0092-a-watch-is-a-task-that-keeps-looking.md) and
  [0117](0117-a-task-thread-streams-and-reports-once.md))
- Date: 2026-12-28

## Context

Home marked too much as needing the owner. One failed routine run, every
finished result ("Ready for review"), a reply the owner stopped, a watch's
finding and every bot suggestion all showed up as rows the owner had to clear.
Work that was going fine looked the same as work that had stopped. Each client
also counted "needs you" its own way: the sidebar added bot chats, the tab
counted rows, and the phone counted states. The push badge used yet another
number. Snoozes lived in browser storage, so the phone never saw them.

## Decision

**One pure function decides each task's phase and ask.** `taskPhase` and
`taskAsk` in `apps/web/src/shared/task-state.ts` take the facts the server
already has: status, waits, hand-offs, trouble, `waitingFor`, result,
`stoppedAt` and `dueAt`.

- The phase is what the work is doing. The list of phases is `TaskPhase` in
  that file.
- The ask is set only while the work stays stopped until the owner acts. The
  kinds are `AskKind`: an approval, a question, something to fix, a sign-in,
  or one of the owner's own to-dos that is due.
- The phase is derived and never stored, so ADR 0149's state machine still
  owns `status`.

**What is not an ask.**

- **A finished result** is an unread update. A new `seen_at` column drives the
  unread dot, and opening the task marks it seen. A result that arrives while
  the owner has the task open is already seen.
- **A reply the owner stopped** is phase `stopped`. A new `stopped_at` column
  records it, so stopping no longer writes a result text (this amends 0117).
- **A watch's finding** is an unread update on the watch itself. It no longer
  opens a "finding" task (this amends 0092). A first look that finds nothing
  is not unread.
- **A bot's suggestion** goes under a folded "Ideas from your bots" section.
- **An unsent T3 Code hand-off** is `waiting` while `retryUnsent` still retries
  it. It becomes a `fix` ask only once the run deadline has passed.

**A routine opens trouble only when it needs the owner.** Trouble opens when
the routine is paused, when a run ends `needs_you`, or when it fails twice in
a row (`routineTroubleAsks` in `task-state.ts`). One failed run shows only in
the Scheduled tab: the routine's row quietly says when it failed and when it
runs again, from the routine's `lastTrouble` field. Once the routine asks, the
row says it is in Needs you.

**A bot-made to-do records the bot.** `create_task` saves the bot that called
it with origin `bot`, and the task reads "Added by <bot>". A to-do is an ask
only when it is the owner's own and is due by the end of the owner's day, in
the owner's time zone.

**The server counts.** `GET /tasks` returns `{ tasks, asks, needsYou }`:

- `asks` are asks from outside any task: a bot's own chat, a hand-off with no
  task, and the T3 Code sign-in.
- `needsYou` counts every ask that is not snoozed.

The sidebar, the Needs-you tab, the palette and the phone all read
`needsYou`; none of them counts on its own.

**Snoozes live on the server.** `POST /tasks/snooze` takes a key (`askKey` in
`apps/web/src/core-plugins/tasks/contract.ts`) and a time, and stores it in an
`ask_snoozes` table. A snoozed ask leaves the count and shows in a folded
"Later" section until its time. `POST /tasks/:id/seen` marks an update read.

**A push goes out once, when an ask opens.** A routine pushes when it starts
to ask, not on every failure and not again when it pauses.

**Home has four tabs:**

- **Needs you** shows one card per ask, answered in place.
- **Activity** has Updates, Running, Ideas (folded) and Done (folded).
- **To-dos** lists the owner's own to-dos and the ones bots added.
- **Scheduled** lists the routines.

The old `?tab=progress` and `?tab=done` links open Activity.

**A finished update closes itself.** When its bot proposed closing it, the
update closes 15 minutes after the owner saw it, at the next check-in tick
(`closeSeenProposals`). This replaces 0094's close-after-seen rule.

**The morning brief** counts the needs-you number, new updates and ideas
(`briefOf` in `apps/web/src/core-plugins/tasks/brief.ts`).

## Consequences

- The task wire format drops `state` and adds `phase`, `ask`, `unread` and
  `snoozedUntil`. `GET /tasks` now returns an object, not an array, so the
  Android client must change with it.
- A due to-do gets no push of its own. It counts in `needsYou` and in the
  morning brief.
- T3 Code's pre-expiry sign-in warning is still a push, but not an ask: the
  sign-in still works until it runs out.
- `retryUnsent`'s deadline decides when an unsent hand-off starts to ask, so
  it must stay `pastDeadline` in `handoffs.verify.ts`.
