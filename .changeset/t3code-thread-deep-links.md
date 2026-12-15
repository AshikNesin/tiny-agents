---
"tiny-agents": patch
---

Support clickable T3 Code thread deep links (`t3-thread://v2/<environmentId>/<threadId>`) in hand-off cards (`handoffLink` in `apps/web/src/client/lib/handoff-link.ts`, `HandoffSummary` in `apps/web/src/client/components/HandoffSummary.tsx`) and chat Markdown (`apps/web/src/client/lib/markdown-view.tsx`). Links open in T3 Code Web using `baseUrl` from `T3CodeStatus` (`apps/web/src/server/api/t3code/t3code.status.ts`) with a fallback to the `t3code://threads/...` desktop deep link, and hand-off cards show a secondary "Open in T3 Code app" icon link alongside the web link.
