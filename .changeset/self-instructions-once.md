---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

`SELF_INSTRUCTIONS_ONCE=1` stops a bot's instructions from being sent twice per request: the self-improve section (`createSelfImproveCapability` in `packages/agent/src/toolkits/self-improve.ts`) then points at the `<instructions>` section instead of repeating its text. Off by default.
