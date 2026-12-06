---
"tiny-agents": patch
---

MCP sign-in requests that follow redirects now go through the shared outbound guard (`mcpFetch` in `apps/web/src/server/api/connections/mcp-fetch.ts`), so each hop is checked. When a redirect leaves the server's origin, the authorization header and the connection's own secret header are dropped. `connectMcp` also closes the transport when listing the server's tools fails.
