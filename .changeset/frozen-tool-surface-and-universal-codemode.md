---
"tiny-agents": minor
"@tiny-agents/agent": minor
---

Rebuild the tools primitive around a byte-frozen `tools[]` surface, durable universal `codemode`, and cache-safe discovery (ADR 0080): replace mutating `tool_search` and sandbox-only `codemode` with the automatic `tools` capability (`codemode`, `find_tools`, `call_tool`), catalog non-core built-in toolkits and all MCP connections via `modelTools` when `tools` is enabled, propagate non-destructive MCP `readOnly` hints, fence/truncate MCP text output, and project nested tool approvals onto parent tool call rows.
