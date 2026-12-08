---
"tiny-agents": patch
---

The browser's and the computer's VNC bridges are built by one `createLiveVnc` in `apps/web/src/server/api/live/desktop.vnc.ts`, which owns the bot and page ticket stores, their rate limit and both upgrade paths. `browser.vnc.ts` and `computer.vnc.ts` now only give their ticket shapes and how a ticket finds its live session, and keep their exported names.
