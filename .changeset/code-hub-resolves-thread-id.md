---
"tiny-agents": patch
---

`CodeHub.resolve` in `apps/web/src/server/api/code/code.hub.ts` returns a Code thread's own id beside its harness address, and every hub event about a thread carries that id (`keyedEvent` in `code.threads.ts`), so the routes, the turn send lock, bots, watcher and boot no longer translate the address back to the id themselves. No visible change.
