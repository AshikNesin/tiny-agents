---
"tiny-agents": patch
---

An agent review is marked as reviewing before its turn starts (`startAgentReview` in `reviews.findings.ts`). A turn that ended before the review call returned had its report dropped and left the review stuck as reviewing. If the turn cannot start, the mark is cleared.
