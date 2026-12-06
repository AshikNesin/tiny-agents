---
"tiny-agents": patch
---

MCP connections now check and pin the server's address on every request, not only when the URL is saved. `mcpFetch` (`apps/web/src/server/api/connections/mcp-fetch.ts`) resolves the server's host through the shared outbound guard, refuses a private address unless private MCP servers are allowed, and connects only to the address it checked. `connectMcp` requires that fetch for a network transport, and the sign-in flow in `ConnectionManager` uses it too, so a server whose name later resolves to an internal address is no longer reached. Whether private servers are allowed is `mcpPrivateNetwork` on the app root (`apps/web/src/server/app-root.ts`), on outside production as before, and the URL check on save reads the same value. A connection attempt that fails now closes its transport, so a failed SSE fallback no longer keeps reconnecting in the background.
