---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

Auto-review works again on chat models that think before they answer or refuse a temperature, such as Claude Haiku 5.5: `packages/agent/src/classifier.ts` leaves room and time for the thinking, and leaves the temperature out where the model catalog says it is refused. What auto-review approves has not changed, and a failed or cut-off answer still never approves.
