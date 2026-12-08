---
"tiny-agents": patch
---

A sandbox place and a browser place can no longer declare the same setting without the sandbox side being told. The settings of every place socket now live in one module, `place-settings.ts` in `apps/web/src/server/api/options/`, which replaces `sandbox-settings.ts` and `browser-settings.ts`. It lists each socket once (`SOCKETS`), checks every place's keys against the core and against every other socket's places in both directions, and gives the options routes, boot, `secrets:rotate`, the sandbox host and the browser sessions one way to list, save, read and reseal a place's settings without naming its socket.
