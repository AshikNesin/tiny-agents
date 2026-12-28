# ADR 0092: A watch is a task that keeps looking, and self-started turns have a daily limit

- Status: **accepted** (builds on [0090](0090-bots-check-in-and-suggest-work.md)); a finding is an unread update on the watch since [0157](0157-home-flags-only-what-waits-on-the-owner.md)
- Date: 2026-12-13

## Context

ADR 0090 let a bot check in on its own tasks and its chat. It could not
keep an eye on anything outside the app, and nothing bounded how many
turns bots started without being asked.

## Decision

- **A watch is a task with origin `watch`.** The owner hands it over
  from Home with "Keep watching" on (`TaskHandOverBody.watch`). It has
  its own thread like any task, so its steps, approvals and questions
  show on its task page.
- **The bot looks with its tools.** The first look is the baseline.
  After that the watch is looked at once per check-in time
  (`tickWatches` in `tasks.checkin.ts`), whatever the bot's autonomy
  level, because the owner asked for it. A look runs unattended, so
  tools set to Ask wait for the owner.
- **A look that finds nothing is silent.** The bot replies with the
  exact phrase in `shared/checkin.ts` (`NOTHING_NEW`) and nothing on
  Home changes.
- **A finding is a row on Home.** Its first line becomes a suggested
  task for the same bot, with Start and Dismiss. Start hands it to the
  bot; Dismiss is how the owner says "seen". A finding whose title
  matches an open or dismissed task of that bot is not added again.
- **The watch ends when the owner marks it done.**
- **Self-started turns have a daily limit** (`selfStartLimit` in
  `shared/checkin.ts`). Looks, follow-ups and suggestions a bot starts
  itself are counted in `bot_self_starts`. At the limit, looks and
  follow-ups are skipped until the owner's next day, and a suggestion
  waits for the owner to press Start.

## Consequences

- The limit counts turns, not money. A turn's cost is known only as a
  running total per conversation, so a daily money figure for
  self-started work cannot be read without new bookkeeping.
- The limit is one number for all bots. The owner sets it in Settings
  (the option `selfStartsPerDay`); 0 stops bots starting anything on
  their own.
- A watch is only as good as the bot's tools: a bot with no connection
  to the inbox cannot watch the inbox.
- Looks happen at the check-in times, a few times a day. A watch is not
  an alert within minutes.

## Alternatives considered

- **A watch as a routine.** Routines already run prompts on a schedule,
  but a routine's output is a message in a chat, not a row the owner
  can start or dismiss, and it reports every run.
- **A watches table apart from tasks.** A watch needs a thread, a place
  for its approvals and a row on Home, which a task already has.
