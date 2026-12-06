---
"tiny-agents": patch
---

A plugin now says which Settings switch turns its tools on and which tools a bot and a project bot get (`feature` and `defaults` in `packages/plugin/src/index.ts`), so the core no longer lists them by hand. Browser and computer close their own sessions and attach their own live-view sockets. One turn lifecycle (`turnLifecycle` in `apps/web/src/server/api/bots/bots.settled.ts`) now tells plugins every turn event. Bots keep the same tools; they are listed in a new order.
