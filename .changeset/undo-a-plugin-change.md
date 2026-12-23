---
"tiny-agents": minor
"@groot/web": minor
"@tiny-agents/agent": minor
---

A change to a plugin can be undone. The app keeps the last versions of each plugin that ran; "Undo last change" on the plugin's row, in Settings or in the chat, goes back one and runs it at once. Bots get an `undo_plugin` tool (ADR 0141).
