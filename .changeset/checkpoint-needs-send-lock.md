---
"tiny-agents": patch
---

A Code thread's checkpoint can only be taken while the thread's send lock is held. `takeCheckpoint` and `checkpointTurn` in `code.checkpoints.ts` take a `SendLock`, and only `holdSendLock` in `code.hub.ts` makes one. Leaving the lock out, as the turn-end checkpoint did before b2c119d, no longer typechecks. `tests/server/interleavings/checkpoints.test.ts` calls `takeCheckpoint` as the turn end, a revert and a rewind do, with a fake git port, in every order its git calls can finish in. It also models b2c119d's parent, where the turn end skipped the lock, to show that the check finds the dropped checkpoint.
