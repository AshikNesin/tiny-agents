---
"tiny-agents": minor
"@tiny-agents/agent": patch
---

A conversation can now be owned as `outside`: driven by a caller that is not tiny-agents, with the owner still reachable (`ConversationOwner` in `apps/web/src/server/api/bots/bots.owner.ts`). It is never an owner turn, so owner-only tools refuse, and the vault asks on every use. `outsideCallerConfig` (`bots.conversation.ts`) compiles a bot's settings for such a caller, without auto-review and without the `questions` toolkit. Each tool spec on the harness tool surface also says whether it is `chatOnly`. ADR 0081.
