# ADR 0090: A bot checks in on its own and suggests work

- Status: **accepted** (builds on [0088](0088-a-task-is-handed-work-with-its-own-thread.md))
- Date: 2026-12-13

## Context

A bot only worked when the owner wrote to it or a routine fired. Work
that stalled on someone else stayed stalled until the owner remembered
it, and a bot that could see an obvious next step said nothing.

## Decision

- **A bot has an autonomy level** (`shared/autonomy.ts`, column
  `bots.autonomy`): only when asked, suggest, or do the safe part. The
  default is the last one. It is set in the bot's Tools tab. No level
  lets a bot skip an approval: a tool set to Ask still waits.
- **A bot checks in a few times a day.** The hours, the daily
  suggestion budget and the follow-up delay are constants in
  `shared/checkin.ts`. One job (`tasks-checkin`) ticks and runs the
  check-ins that are due in the owner's time zone
  (`tasks.checkin.ts`). Home's bot never checks in.
- **A check-in that sees nothing new costs nothing.** It gathers the
  bot's open and recently finished tasks, its dismissed suggestions and
  what the owner last said to it, and hashes them. If the hash matches
  the last check-in (`bot_checkins`), no model is called.
- **Otherwise a small model call returns nothing or one suggestion**
  with a one-line reason. A suggestion is a task with origin
  `suggestion`. At "suggest" it waits on Home with Start and Dismiss.
  At "do the safe part" the bot starts it at once in the task's own
  thread.
- **Dismissed suggestions are remembered** (`tasks.dismissed_at`) and
  are given to the model as things not to suggest again; a suggestion
  whose title matches a dismissed or open one is dropped.
- **A check-in follows up on stalled work.** A task that has waited on
  someone else longer than the follow-up delay gets one nudge in its
  thread (`tasks.followed_up_at`), a bounded number per check-in.
- **The brief**: one line counting what finished in the last day and
  what is open (`briefOf`). It is computed from the task list, not
  written by a model. Home no longer shows it (ADR 0104): the section
  headings and tab counts already say the same; the morning push still
  sends it (ADR 0094).
- **A task that needs the owner pushes to the phone** and the
  notification opens the task's page.

## Consequences

- A check-in reads only the bot's tasks and its chat. It does not read
  mail, a calendar or any connected service, so it cannot notice
  something that happened outside the app. Watching outside sources is
  not built.
- The only spending limit is the suggestion budget and the unchanged
  check-in. There is no per-bot token or money cap.
- A suggestion started at "do the safe part" runs unattended, so it
  follows the unattended rules: Ask tools wait for the owner.
- There is no level that lets a bot send or pay without asking.

## Alternatives considered

- **A full agent turn at every check-in.** It could use tools to look
  around, but five turns a day per bot with nothing to report is cost
  and noise. The digest and a side call keep an idle bot free.
- **A model-written morning brief.** Reads nicer, but it is a model
  call to restate counts the list already has.
