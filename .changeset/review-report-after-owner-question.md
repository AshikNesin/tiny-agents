---
"tiny-agents": patch
---

An agent review no longer stays "reviewing" forever when the owner asks a question while it runs. `onReviewTurnEnded` in `reviews.findings.ts` used to judge a turn by its last user message. An owner question sent into the running review turn became that last message, so the report was dropped and the review was never cleared. It now reads the answer to the latest review request, and `code_reviews.answered_request_id` records which request was already read, so a later turn never re-reads an old report.
