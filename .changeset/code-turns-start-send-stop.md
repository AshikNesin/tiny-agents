---
"tiny-agents": patch
---

`code.turns.ts` now owns starting, sending and stopping a Code turn. `startFirstTurn` starts a project thread and records its run, and a run that cannot be recorded no longer fails a thread that already started (the create route and bot hand-offs use it). `sendLocked` sends for a caller that already holds the thread's send lock (bots, rewind and Auto-fix passes). `stopTurn` marks the run stopping before it interrupts, so a pass that times out (`timeOutPass` in `code.passes.ts`) and an undone rewind now record their run as stopped, not done. An Auto-fix pass now syncs the worktree and sends under the thread's send lock, so a rewind or revert cannot run in between, and a run it cannot record no longer stops a pass that was sent as send_failed.
