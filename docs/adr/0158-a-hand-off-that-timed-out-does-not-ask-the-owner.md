# ADR 0158: A hand-off that timed out fails, and does not ask the owner

- Status: **accepted** (amends [0113](0113-a-coding-result-is-checked-against-github.md): a run with no answer by its deadline, and an unsent hand-off past it, become `failed`, not `needs_user` or `unsent` for good; amends [0157](0157-home-flags-only-what-waits-on-the-owner.md): an unsent hand-off is never an ask)
- Date: 2026-12-28

## Context

ADR 0157 made Home list only asks: things the owner alone can settle. Two
T3 Code timeouts still reached it, and neither is a question:

- A run with no answer by `RUN_DEADLINE_MS` became `needs_user` with the
  text "No answer from T3 Code in 6h." (0113). The owner has nothing to
  answer, and the card stayed in Needs you until dismissed, even on a
  hand-off whose pull request GitHub showed merged.
- An unsent hand-off is sent again only while it is younger than the
  deadline (0113). Past it the row stayed `unsent` for good, and 0157 turned
  that into a `fix` ask that nothing could clear: only a `needs_user`
  hand-off can be dismissed.

Both came from T3 Code being out of reach (the relay answered HTTP 530), not
from a fault in the hand-off protocol.

## Decision

- **No answer by the deadline is `failed`.** The summary is the same
  sentence, the question is empty, and the bot is still told so it can tell
  the owner or ask again with `code_send`.
- **An unsent hand-off past the deadline is `failed`.** The watch moves it
  (`dropUnsentBefore`, `unsent → failed` in the hand-off machine), says it
  was never started, and sends the ordinary `code.update` push once. It is
  not sent later.
- **`needs_user` means a real question**: one T3 Code asked, or a claim
  GitHub contradicts, or CI still pending at the deadline (0113, unchanged).
- **An unsent hand-off is never an ask.** While it is retried the task is
  `waiting`; after that it has failed. `handoffAsk` in
  `apps/web/src/shared/task-state.ts` owns this.
- Migration `0074_handoff_timeouts_stop_asking.sql` moves the rows that
  were already stuck, without a push.

## Consequences

- A failed hand-off shows as Failed on its card in the task or chat and
  raises no count. The owner learns of it from the push and from the bot.
- A hand-off that timed out after an earlier run merged its pull request
  reads Failed with the merged pull request beside it: the last run is what
  failed.
