---
"tiny-agents": patch
---

A Code thread's checkpoint can only be taken while the thread's send lock is held. `takeCheckpoint` and `checkpointTurn` in `code.checkpoints.ts` take a `SendLock`, and only `holdSendLock` in `code.hub.ts` makes one. Leaving the lock out, as the turn-end checkpoint did before b2c119d, no longer typechecks. `tests/server/interleavings/checkpoints.test.ts` runs a turn end, a revert and a rewind through every order their git calls can finish in, and replays b2c119d's parent to show that the check finds the dropped checkpoint. No visible change.
