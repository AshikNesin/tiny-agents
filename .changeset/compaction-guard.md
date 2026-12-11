---
"@tiny-agents/agent": minor
---

A chat stops summarizing itself on its own when that does not help (`packages/agent/src/compaction-guard.ts`). A threshold summary waits until the chat has grown by max(1,024 tokens, 5% of its budget) since the last one, and automatic summarizing turns off for the chat, with one warning to the runtime's report, after two summaries in a row leave it at 70% or more of its budget or two in a row fail. Summaries on overflow and on request always run. The budget is the model's context window, capped by the context ceiling (`packages/agent/src/context-ceiling.ts`).
