---
"@tiny-agents/models": minor
"@tiny-agents/agent": minor
"tiny-agents": minor
---

Auto-review now works with any configured chat model when no dedicated classifier model is set (`packages/models/src/model-catalog.ts`, `packages/agent/src/classifier.ts`). Dedicated classifier models keep the fast `models.classify` path; chat-model reviews run a structured JSON check with strict fail-closed validation, and Settings → Models lets you pick either a classifier or a chat model for Auto-review.
