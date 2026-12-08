---
"tiny-agents": patch
---

A pull request review's lifecycle now lives in `apps/web/src/client/lib/code/reviews.ts`, and its query keys in `codeKeys`. `useReviewActions` opens a review (writing its detail and refreshing the Reviews list), closes one (taking it out of the list first and re-reading the list if the call fails) and saves the Reviews list settings (refreshing the inbox). `usePullReview` runs Update, the agent's review and deciding a finding. Closing a review from its own page now takes it out of the Reviews list too; before, it stayed there until the list was read again. Update re-reads the conversations and files by invalidating their queries, without the refresh counter `PullReview.tsx` kept.
