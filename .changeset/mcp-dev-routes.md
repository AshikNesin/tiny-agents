---
"tiny-agents": patch
---

In development the server now sends `/mcp` and `/oauth/*` to the app, not to Vite, so an MCP client can connect to a dev instance (`apps/web/src/server/entry.node.ts`). The API keys card in Settings → MCP shows its `Authorization: Bearer <key>` hint once, where it was garbled (`packages/shell/src/components/McpSettings.tsx`).
