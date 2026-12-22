---
"tiny-agents": minor
"@groot/web": minor
"@tiny-agents/t3code": patch
---

Settings folds the Observability and T3 Code tabs into Server and Use from other apps (`apps/web/src/client/pages/settings/sections.ts`). Old `/settings/observability` and `/settings/t3code` links redirect to `/settings/server` and `/settings/mcp` while preserving query strings and hashes.
