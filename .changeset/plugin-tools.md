---
"tiny-agents": minor
"@groot/web": minor
---

A plugin of your own can now give your bots new tools. Add a `tools` list to its `plugin.ts`, each with a name, a description, a JSON Schema for its arguments and a `run` function. Once you approve the plugin, Settings, Plugins names the tools it gives and every bot can find them; a bot asks you in chat before each call until you allow that tool for that bot. `docs/guides/your-own-plugin.md` has an example (ADR 0127).
