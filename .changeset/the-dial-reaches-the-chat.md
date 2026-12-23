---
"tiny-agents": minor
"@tiny-agents/agent": minor
"@groot/web": minor
---

A bot's autonomy dial now applies in its own chat, not only in its tasks. At **Do the safe part** the bot writes files, drafts and memory without an approval card; at **Do it, tell me** it also sends, posts and runs commands without one. Deleting, new credentials and vault use still ask, and so does anything a guest, another bot or a scheduled run started. Before, every such call in the chat went to auto-review and then to a card.
