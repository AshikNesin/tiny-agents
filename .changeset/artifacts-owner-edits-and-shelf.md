---
"@tiny-agents/agent": minor
"tiny-agents": minor
---

HTML artifacts written as fragments get a plain default page, and pages can load Chart.js from `/api/v1/artifact-lib/chart.js` (`apps/web/src/server/api/artifacts/artifacts.frame.ts`). The owner can edit an artifact's source in the panel and save it as a new version (`POST /api/v1/bots/:id/artifacts/:artifactId/versions`), and the bot is told, once per chat that saw it, that the owner changed it (`artifactNotices` in `artifacts.service.ts`, ADR 0083).
