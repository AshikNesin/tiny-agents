---
"tiny-agents": patch
---

Lint rule R28 (`repo/no-raw-outbound` in `scripts/lint/repo-plugin.mjs`) stops server code from sending a request outside `outboundFetch` or `guardedGet`. A bare `fetch`, `pinnedFetch`, or an undici or `node:http(s)` request call fails the lint, unless the file is listed in R28's except list in `scripts/lint/boundaries.ts`. `outboundFetch` now returns a redirect unfollowed when the caller asks for `redirect: "manual"`, so the MCP fetch and web push no longer call `pinnedFetch` themselves. No visible change.
