---
"tiny-agents": minor
"@groot/web": minor
---

A bot can write a plugin for you. Ask one in your own chat and it saves the files with its new `write_plugin` tool; nothing runs until you approve it in Settings, Plugins. A plugin that changed after you approved it now shows as a diff, with removed lines in red and added lines in green, and the version you approved keeps running until you approve the change, also across a server restart (ADR 0126).
