---
"tiny-agents": patch
---

The turn checkpoint now runs under the thread's send lock (`sendLockKey` in `apps/web/src/server/api/code/code.hub.ts`), the same lock a send and a revert hold. Before, a turn that ended while a revert was checkpointing could pick the same checkpoint number, and one of the two checkpoints was silently dropped. The lock is reserved as soon as the turn-end event arrives, so a send right after it waits for the checkpoint.
