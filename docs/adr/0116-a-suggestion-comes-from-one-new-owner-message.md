# ADR 0116: A suggestion comes from one new owner message, read once

- Status: **accepted** (replaces the suggestion half of
  [0090](0090-bots-check-in-and-suggest-work.md) and the ranking, holding
  and "offered again" parts of
  [0094](0094-close-in-one-tap-held-suggestions-and-the-brief.md))
- Date: 2026-12-20

## Context

The owner saw the same work suggested again and again, including asks a
bot had already answered in chat. Three things in the first design
caused it:

- A check-in re-read the bot's last six owner messages whenever anything
  about the bot changed, so one ask was judged many times and came back
  under a new title each time.
- The model was shown the owner's messages without the bot's replies, so
  an ask the bot had answered looked the same as one it had ignored.
- The only guard against a repeat was a title that matched letter for
  letter. "Check refund amount for booking X" and "Fetch refund amount
  for the Chennai ticket" both passed.

## Decision

- **A check-in reads only what is new.** `bot_checkins.seen_at` is the
  time of the last chat line a check-in read. `exchangeAfter` in
  `shared/checkin.ts` returns the lines after it, capped at
  `EXCHANGE_LINES`. A check-in that asks a model moves `seen_at` to the
  end of what it read, whatever the answer, so a message is judged once.
- **No new owner message, no model call.** This replaces the hash of the
  gathered state.
- **The model sees both sides.** The new chat is the owner's lines and
  the bot's replies, with the tools each reply used
  (`lineOf` in `server/api/tasks/tasks.checkin.ts`).
- **The chat must have gone quiet.** A check-in waits until the last new
  line is `SETTLED_AFTER_MS` old and no turn is running. It does not use
  up its slot while it waits, so the ten-minute tick tries again.
- **A suggestion names the owner line it comes from.** The verdict
  carries `FROM: <line number>` (`parseVerdict`). A verdict without it,
  or one that points at the bot's own line, makes no task. The task
  quotes the line in its description and stores
  `suggestion:<bot>:<message>` as `tasks.source_key`, which is unique.
- **A check-in takes down what the chat dealt with.** The bot's open
  suggestions are listed as `S1, S2, …`; a `HANDLED:` line dismisses the
  ones named, with the reason `HANDLED_REASON`.
- **A suggestion nobody starts expires** after `SUGGESTION_KEPT_MS`
  (`expireSuggestions` in `tasks.service.ts`).
- **"Not now" brings the same suggestion back** after `SNOOZED_FOR_MS`
  (`offerSnoozedAgain`), instead of letting the model think of it again.
- **Over the day's budget, the ask waits.** `seen_at` does not move, so
  the next day's check-in reads the same lines. `tasks.held`,
  `tasks.rank`, the `URGENCY:` line and the back-off counter are removed.

## Consequences

- A bot no longer suggests work from its instructions alone. Work that
  should happen without the owner saying anything is a schedule or a
  watch.
- A chat longer than `EXCHANGE_LINES` lines between two check-ins is
  read from its end; an ask before that is not judged.
- An ask the bot answered with a question is judged as it stands when
  the chat goes quiet. If the model says nothing is left undone, the ask
  is not looked at again.
- Follow-ups, watches and the morning brief are unchanged. The brief no
  longer releases held suggestions, because there are none.
- Memory is unchanged: a check-in never read it.
- Migration `0068` sets each bot's `seen_at` to its last check-in, so old
  chat is not judged again, and dismisses the suggestions that were held.

## Alternatives considered

- **Fuzzy or embedding title matching.** It guesses whether two titles
  mean the same work. Reading each message once makes the question not
  come up.
- **A better prompt on the same inputs.** The model still could not see
  whether an ask was answered, and would still be asked about it at
  every check-in.
- **Judging at the end of every turn.** It would suggest work in the
  middle of a conversation that is about to do it.
