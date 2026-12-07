---
"tiny-agents": minor
---

Where the sandbox runs is now a plugin. A plugin offers a place (`SandboxPlace` in `packages/sandbox/src/place.ts`) with its own settings, which Settings → Features → Sandbox draws and stores, and the core asks the chosen place for the machine, knowing none by name. Your VM and the MicroVM are the two plugins; saved VM settings read the same. A provider is now a package that exports a plugin: install it, list it in `plugins.ts`, and choose it in Settings. See ADR 0071.
