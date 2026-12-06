---
"tiny-agents": patch
---

`startAgentReview` in `reviews.findings.ts` now claims a review before its turn starts, and only when no agent review holds it, so two requests at once start one review. Before, a turn that ended before the review call returned had its report dropped and left the review stuck as reviewing. If the turn cannot start, the claim is cleared. A turn whose question is not the review request (an earlier question still running) no longer ends the review.
