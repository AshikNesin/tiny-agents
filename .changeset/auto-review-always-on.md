---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

Auto-review is now always on for normal bot conversations whenever a classifier model is configured in Settings → Models (`agentConfig` in `apps/web/src/server/api/bots/bots.conversation.ts`), while outside callers (`outsideCallerConfig`), unattended runs, `askOnly` tools and vault approvals still ask the owner directly. When no classifier model is configured, `createReviewer` (`packages/agent/src/reviewer.ts`) skips review cleanly without warning spam and falls back to asking the owner.
