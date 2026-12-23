---
"tiny-agents": minor
"@groot/web": minor
---

A plugin of your own can now remember things. Its `fetch` and each tool's `run` get a store as their second argument, with `get`, `set`, `delete` and `list`. Each plugin has its own store in the app's database, so the data survives a restart and an approved change and is part of your backup (ADR 0128).
