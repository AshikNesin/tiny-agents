---
"tiny-agents": minor
"@tiny-agents/t3code": minor
---

A coding hand-off can no longer hang. Every request to T3 Code gives up after `MCP_REQUEST_TIMEOUT_MS` (`packages/t3code/src/mcp.ts`), and open hand-offs are read at the same time. A run gets no more than `RUN_DEADLINE_MS` (`apps/web/src/server/api/t3code/handoffs.verify.ts`); after that it asks you, with "No answer from T3 Code in 6h." A turn that ends without a result keeps waiting, because T3 Code lets a later turn submit it. A request that was not sent because T3 Code was down is sent once T3 Code answers again, under the same id. Stop now steers the cancel into T3 Code's running turn, and the hand-off shows Stopping until that turn ends.
