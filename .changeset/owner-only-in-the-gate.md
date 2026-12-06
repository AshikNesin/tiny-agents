---
"tiny-agents": patch
---

The tool gate now refuses an owner-only tool outside the owner's own turn (in a chat shared with guests, a routine run or another bot's message), with one message for every such tool, before it asks for approval. Tasks, routines, memory, self-improve and the bot builder mark their tools `ownerOnly` instead of each store checking the turn with its own wording; a guest is still refused. Routines now tell the bots feature which conversations they own (`ownsConversation` in `apps/web/src/server/api/routines/routines.plugin.ts`), so the bots feature no longer reads the routines tables.
