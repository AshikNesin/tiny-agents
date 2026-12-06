---
"tiny-agents": patch
---

MCP sign-in requests that follow redirects now go through the shared outbound guard (`mcpFetch` in `apps/web/src/server/api/connections/mcp-fetch.ts`), so each hop is checked and an authorization header is dropped when a redirect leaves the server's origin. `connectMcp` also closes the transport when listing the server's tools fails.
