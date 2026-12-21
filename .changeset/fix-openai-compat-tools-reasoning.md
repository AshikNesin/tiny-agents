---
"@tiny-agents/models": patch
"@tiny-agents/agent": patch
---

Recover from strict OpenAI-compatible provider errors when a model tries to call a cataloged tool directly instead of via `call_tool`/`codemode`, and strip unsupported `reasoning_content` / `reasoning` / `reasoning_text` properties from replayed assistant messages (`packages/models/src/openai-compat.ts`, `packages/models/src/discovery.ts`, `packages/agent/src/context-trim.ts`, `packages/agent/src/tools-primitive.ts`, `packages/agent/src/runtime.ts`).
