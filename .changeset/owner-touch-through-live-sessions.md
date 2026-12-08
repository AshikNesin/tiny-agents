---
"tiny-agents": patch
---

Owner activity on a live browser or desktop now goes through `ownerTouch` in `packages/sandbox/src/live-sessions.ts`, which stamps the session's clock. The VNC ticket, resize and open-app routes in `apps/web/src/server/api/live/live.router.ts` and the VNC bridges in `browser.vnc.ts` and `computer.vnc.ts` used to write `Date.now()` into the session themselves, past the clock the idle sweep reads. A takeover is stamped by the session's own `takeOver`, so the router's `touchOnTakeover` flag is gone.
