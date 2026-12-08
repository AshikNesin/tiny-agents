---
"tiny-agents": patch
---

`packages/agent/src/tool-text.ts` holds the agent's one error text (`errorText`) and one truncation (`truncated`); the copies in the toolkits, the trace, MCP, the reviewer and the harness host use them. A cut result now always ends with `… (N more characters)`: `web_fetch` and `http_request` said `[truncated: N more characters]` after a blank line, and the coding and sandbox commands and the computer's clipboard said `… (truncated)` without the count.
