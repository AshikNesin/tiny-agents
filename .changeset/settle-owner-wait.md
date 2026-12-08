---
"tiny-agents": patch
---

Settling an owner wait is one `settleOwnerWait` in `packages/agent/src/waiting.ts`, the twin of `parkForOwner`. In one commit it checks the tool call is still live and its document pending, wakes the parked call, writes the answer, and turns a call that was sealed meanwhile into the kind's not-pending error. `recordDecision`, `recordYoloDecision`, `recordAnswers` and `settleRequest` now give only their pending check and their write, and take the harness instead of a transaction; `approvalNotPending` and `questionNotPending` are gone, and `AgentRuntime` no longer wraps each settle in its own commit and catch. The not-pending error classes are unchanged.
