---
"tiny-agents": patch
---

Each tab now follows all its live updates over one connection (`/api/v1/streams`, in `apps/web/src/server/api/bots/bots.streams.ts`). Over plain HTTP a browser opens at most six connections per host, and two Code thread pages side by side used to take all of them, so the second page never loaded.
