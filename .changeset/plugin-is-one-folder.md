---
"tiny-agents": patch
"@groot/web": patch
---

Every plugin lives in one folder, `apps/web/src/core-plugins/<id>/`, with `plugin.ts`, `web.tsx`, `contract.ts`, `server/` and `web/`. What the rest of the app uses from a plugin is listed in its `server/public.ts` and `web/public.ts`. The lint rules for server and client code cover the folder through `withPluginFolders` in `scripts/lint/boundaries.ts`, and `tests/server/checks/plugin-shape.test.ts` holds its shape (ADR 0124). Nothing changes for someone using the app.
