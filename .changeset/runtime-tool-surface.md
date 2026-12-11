---
"@tiny-agents/agent": minor
---

`AgentRuntime.toolSurface(selection)` gives a caller that is not an engine the same tool surface a harness gets: the tools a selection allows, and `run`, which sends one call through the gate (`packages/agent/src/harness-host.ts`). Each listed tool now also says whether it is `readOnly` and `ownerOnly`. This is the socket an MCP bridge uses to lend a bot's tools to an outside assistant (issue 778).
