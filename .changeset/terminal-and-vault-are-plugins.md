---
"tiny-agents": minor
"@groot/web": minor
---

The terminal and the vault's pages are now plugins, so a bot can change them while the app runs like any other built-in. The vault's services (secrets, step-up, backends) stay in the core, because models, connections and backups depend on them. A sidebar link that a plugin of yours adds to the library now comes after Vault, not before it.
