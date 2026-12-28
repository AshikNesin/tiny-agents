# ADR 0095: One unit of work: routine trouble, review verdicts, and where code runs

- Status: **accepted**, the review verdicts and "where code runs" are removed by the move to T3 Code only ([Code](../features/code.md)) (builds on [0093](0093-answer-on-home-and-the-fourth-level.md) and
  [0094](0094-close-in-one-tap-held-suggestions-and-the-brief.md); amended by
  0100, removed in d46b2002: `auto` means T3 Code
  when reachable, and `code_start` applies the engine itself); when routine trouble opens is replaced by [0157](0157-home-flags-only-what-waits-on-the-owner.md)
- Date: 2026-12-14

## Context

The design doc treats a task as the one unit of work: anything that
needs the owner shows up on Home as a task, and the owner acts on it
there. Three gaps were left. A routine that went wrong only sent a
push and a card in the bot's chat. A pull request review on Home only
linked out to Code. And the owner could not say, for one task, whether
its code should run here or in T3 Code.

## Decision

- **Routine trouble is a task.** When a routine run fails or needs the
  owner, `routines.fire.ts` announces it (`announceRoutineHealth` in
  `bots/bots.events.ts`), and the tasks plugin, which listens while it
  runs (`routineHealthChanged` in `tasks.work.ts`), opens one task per
  routine (`openRoutineTrouble` in `tasks.service.ts`, source key
  `routine:<id>:trouble`, origin `schedule`) with the reason as its
  trouble. A later failure reopens the same task. A run that goes well,
  or deleting the routine, closes it. Neither plugin imports the other.
- **Trouble needs the owner before a bot starts.** `taskState` in
  `shared/task-state.ts` checks trouble before "started", so a task
  that went wrong before any bot ran is Needs you, not Suggested. This
  also covers a hand-over that could not start.
- **Replying starts it.** `replyToTask` on a task with no thread yet
  starts the task's bot with the task, what went wrong and the owner's
  words. Retrying a failed start is the same reply.
- **Review verdicts on Home.** A review row on Home has Approve and
  Request changes (`TaskReviewRow.tsx`), sent through the reviews
  `submit` endpoint. Request changes asks for the summary GitHub needs.
  The review then leaves Home. Your own pull request gets no verdict
  buttons, as GitHub refuses them.
- **Where code runs.** Each task has `code_engine`: `auto` (the bot
  picks), `here` or `t3` (`CODE_ENGINES` in `shared/task-state.ts`).
  `codeGuidance` in `tasks.work.ts` tells the bot which worker to use.
  When the owner asked for T3 Code and it cannot be reached, the bot
  runs the change here and says so.

## Consequences

- Routine trouble still pushes as before. The task is where the owner
  acts on it.
- Amended 2026-12-16: routines used to call `tasks.work.ts` directly.
  They now announce routine health and the tasks plugin listens, so
  either plugin can be removed without editing the other (ADR 0060).
- The engine choice is guidance in the task's context, not a hard
  block on `code_start`.
- The Android Tasks screen does not list pull request reviews, so the
  review verdicts are web only. The engine choice and replying on a
  task that went wrong are on Android too.

## Alternatives considered

- **A Retry button for failed starts.** A reply already restarts the
  task, and lets the owner say what to change.
- **Blocking the other worker in `code_start`.** That would need the
  code toolkit to know about tasks. Guidance is enough for a choice the
  owner can see and change.
