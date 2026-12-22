---
"tiny-agents": patch
"@groot/web": patch
---

A plugin can live in one folder, `apps/web/src/plugins/<id>/`, with `plugin.ts`, `web.tsx`, `contract.ts`, `server/` and `web/`. Memory moved there first, then the sandbox and browser places, `cli` and `web`. The lint rules for server and client code cover the folder through `withPluginFolders` in `scripts/lint/boundaries.ts`, and `tests/server/checks/plugin-shape.test.ts` holds its shape (ADR 0124). Nothing changes for someone using the app.
