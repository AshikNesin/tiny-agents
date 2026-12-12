---
"@tiny-agents/agent": minor
"tiny-agents": minor
---

Artifacts hold images and other files: `artifact_write({from})` saves a PNG, PDF or any non-text file from the sandbox or an attachment as an `image` or `file` artifact, stored once per hash in `artifact_blobs` (migration 0050). A raw route, `/api/v1/bots/:id/artifacts/:artifactId/versions/:seq/raw`, serves any version's bytes under a sandboxing CSP; the panel shows images from it and offers files as downloads (`packages/agent/src/toolkits/artifacts.ts`, `apps/web/src/server/api/artifacts/artifacts.routes.ts`, ADR 0083).
