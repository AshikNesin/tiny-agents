---
"tiny-agents": minor
---

A plugin can add tools to the MCP server through `mcpTools` on its surface (`PluginSurface` in `apps/web/src/server/plugins.ts`). `createMcpServer` asks each running plugin for the caller's tools on every request. Second socket for the outside-assistant MCP bridge (issue 778); no plugin uses it yet.
