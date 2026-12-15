---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

A bot now sends about half as much before its first message on every request. The `codemode` prompt section lists toolkits by name and no longer inlines tool signatures (`codemodeInlineBudget` in `packages/agent/src/runtime.ts`; `CODEMODE_INLINE_TOKENS` restores them), so the model gets a signature from `find_tools` when it needs one. The self-improve section (`createSelfImproveCapability` in `packages/agent/src/toolkits/self-improve.ts`) points at the `<instructions>` section instead of repeating the bot's instructions. The guidance for a bot answering another bot (`BOT_MESSAGE_GUIDANCE` in `apps/web/src/server/api/bots/bots.conversation.ts`) states its token cap without asking the bot to be frugal. `tests/server/app/agent/prompt-budget.test.ts` fails when the static part grows past its ceiling.
