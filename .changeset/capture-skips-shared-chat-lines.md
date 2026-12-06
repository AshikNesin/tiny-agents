---
"tiny-agents": patch
---

Memory capture no longer takes what a guest said as something the owner said. While a bot is shared its memory is off and every message in the chat carries its author; once the bot was unshared, `captureWindow` in `apps/web/src/server/api/memories/memories.runner.ts` read those lines from its old watermark and labelled a guest's words "Owner: …", so a fact about the owner could be saved from them. A user message with an author, and the bot's replies to it, are now left out of capture, as messages from other bots already were.
