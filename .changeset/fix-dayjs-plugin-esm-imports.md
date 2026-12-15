---
"tiny-agents": patch
"@groot/shell": patch
---

Add explicit `.js` extensions to `dayjs/plugin/*` imports (`utc.js`, `timezone.js`, `relativeTime.js`) in `apps/web/src/server/api/past-chats/past-chats.store.ts`, `apps/web/src/shared/checkin.ts`, `apps/web/src/shared/routines-schedule.ts`, and `packages/shell/src/lib/date.utils.ts` so Node 24 ESM resolves them cleanly.
