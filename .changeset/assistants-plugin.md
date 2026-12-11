---
"tiny-agents": minor
---

An outside assistant (Grok, Claude, ChatGPT or any MCP client) can use one bot's tools through `/mcp`. The new `assistants` plugin binds each MCP connection to a bot the owner picks, lists that bot's allowed tools, runs calls through the tool gate, and holds a tool set to ask until the owner approves it in tiny-agents. See "Lending a bot's tools to an outside assistant" in `docs/features/mcp.md` and ADR 0081. The Settings page for it is not built yet; the routes are under `/api/v1/assistants`.
