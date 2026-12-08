---
"tiny-agents": patch
---

A route id that may be a thread or a `review:<id>` is resolved once, by `worktreeOf` in `code.worktrees.ts`: its diff range and its draft comments. The reviews plugin lends its half through `lendWorktrees` (`reviewLender` in `reviews.service.ts`), so the Code module no longer reads or writes `code_reviews` to diff, list a deleted project's worktrees or let go of a thread's worktree; the reviews plugin lets go of a borrowed worktree itself when the thread is archived or deleted (`readThreadChanges`). The review assistant thread now starts through `startTurnIn` in `code.turns.ts`, which shares `openThread` with `startProjectThread`, so its thread row gets its title like every other thread.
