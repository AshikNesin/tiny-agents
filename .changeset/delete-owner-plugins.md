---
"tiny-agents": minor
"@groot/web": minor
"@tiny-agents/agent": minor
---

A plugin of your own can now be deleted: with Delete in Settings, Plugins, or by a bot with its new `delete_plugin` tool, which asks you every time. The plugin is stopped first, then its folder, approval, saved data and allowed tools are removed. Built-in plugins cannot be deleted (ADR 0138).
