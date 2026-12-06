---
"tiny-agents": patch
---

The Code hub (`apps/web/src/server/api/code/code.hub.ts`) takes a project thread's turn checkpoint itself when a turn ends, right after recording the run and before any listener hears of the turn end; pull requests (`onTurnEnded` in `pulls.service.ts`) no longer take it. The hub no longer calls the reviews feature: the reviews plugin reads an agent's review report through the hub's `onEvent` (`readReviewTurns` in `reviews.findings.ts`), so it relies on the code plugin starting before it in `plugins()`.
