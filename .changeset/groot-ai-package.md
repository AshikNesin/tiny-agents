---
"tiny-agents": minor
"@groot/web": minor
"@tiny-agents/agent": minor
"@tiny-agents/plugin": patch
---

The model layer is now groot's shared `@groot/ai` (`packages/ai`), synced from groot, and the app's own models package is gone (ADR 0129). Saved accounts, models and roles are read as before. Settings, Models can connect a tiny-ai-gateway as its own kind, with or without a key: "Detect automatically" recognises one, and its Claude models are called on the Messages API. `@tiny-agents/agent` no longer re-exports the model names; import them from `@groot/ai`. This app's roles and provider options are in `packages/agent/src/model-roles.ts`.
