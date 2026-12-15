---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

`CODEMODE_INLINE_TOKENS` sets how many tokens of tool declarations the `codemode` prompt section inlines on every request (`codemodeInlineBudget` in `packages/agent/src/runtime.ts`; unset keeps pi-durable's default). At 0 the section lists toolkits by name only and the model gets a signature from `find_tools` when it needs one, which roughly halves what a default bot sends before its first message. `tests/server/app/agent/prompt-budget.test.ts` now fails when that static part grows past its ceiling.
