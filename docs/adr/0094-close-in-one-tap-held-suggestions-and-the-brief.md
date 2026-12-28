# ADR 0094: Close in one tap, held suggestions, and the morning brief

- Status: **accepted** (builds on [0090](0090-bots-check-in-and-suggest-work.md) and
  [0093](0093-answer-on-home-and-the-fourth-level.md)); close-after-seen and the brief wording are replaced by [0157](0157-home-flags-only-what-waits-on-the-owner.md)
- Date: 2026-12-14

## Context

The design doc asked for five things ADR 0090 left out: a bot proposing
that a task is done so review is one tap; remembering why a suggestion
was dismissed; ranking suggestions and holding the ones past the daily
budget for the next morning instead of dropping them; the brief as a
message the owner can count on; and a router that knows where recent
work went and offers a second bot when two fit.

## Decision

- **Proposing to close.** A task reply whose last line is exactly
  `READY TO CLOSE` (`CLOSE_MARK`, `splitReply` in
  `server/api/tasks/tasks.protocol.ts`) sets `tasks.close_proposed`. Home shows a
  Done button on every row ready for review, outlined on that task's row. A reply from the owner clears it.
- **Dismiss reasons.** Dismiss takes an optional reason from
  `DISMISS_REASONS` in `shared/checkin.ts`. The check-in prompt lists
  each dismissed title with its reason. "Not now" is offered again
  after a week (`offerAgain`); the other reasons are kept.
- **Ranking and holding.** The judge adds an `URGENCY:` line, stored as
  `tasks.rank`. A suggestion past the day's three is stored with
  `tasks.held` and is not listed. At most `HELD_MAX` wait; past that
  the bot is not asked.
- **The morning brief.** At the owner's first check-in time each day,
  `tickMorning` in `tasks.checkin.ts` releases as many held suggestions
  as the day has room for, most urgent first, then pushes one quiet
  message (event `brief.morning`) with the brief line
  (`briefOf` in `shared/brief.ts`). A day with nothing to say sends
  nothing.
- **Router.** The router sees the owner's recent tasks and the bot each
  went to. It may name a second bot; the hand-over returns it as
  `alternative` and Home offers "Move to …" in its toast.

## Consequences

- The brief is a push, not a chat message: it has no Start buttons.
  The suggestions it counts are on Home.
- The brief push is on by default, unlike the other informational
  events ADR 0093 turned off, because it is the one message the design
  says everything non-urgent waits for.
- A bot that never ends with `READY TO CLOSE` still works; its task
  waits for review as before.

## Alternatives considered

- **A close tool the bot calls.** A tool would need its own approval
  rules; a last-line marker uses the same path as `WAITING ON:`.
- **Free-text dismiss reasons.** Three fixed reasons keep the prompt
  short and let "Not now" expire.
