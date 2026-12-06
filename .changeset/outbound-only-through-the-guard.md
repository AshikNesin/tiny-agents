---
"tiny-agents": patch
---

Lint rule R28 (`repo/no-raw-outbound` in `scripts/lint/repo-plugin.mjs`) stops server code from sending a request outside `outboundFetch` or `guardedGet`. Using `fetch` (called or passed as a value), `global(This).fetch`, `pinnedFetch`, or a request function of undici or `node:http(s)` (named, default or namespace import) fails the lint, unless the file is listed in R28's except list in `scripts/lint/boundaries.ts`. `outboundFetch` now returns a redirect unfollowed when the caller asks for `redirect: "manual"`, so the MCP fetch and web push no longer call `pinnedFetch` themselves. No visible change.
