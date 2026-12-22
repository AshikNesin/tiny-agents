---
"tiny-agents": patch
"@groot/web": patch
"@tiny-agents/plugin": minor
---

A plugin can add to a list another plugin owns. `slot()` in `packages/plugin/src/index.ts` declares the list, a plugin's `give` field adds to it, and `readSlot` reads it. Where the sandbox and the browser run are the first slots, so `PluginSurface` in `apps/web/src/server/plugins.ts` no longer names them (ADR 0122).
