---
"tiny-agents": patch
---

A thread's own writes (a save, a revert, a viewed mark that failed, Refresh, and pushing or discarding Your changes) now go through `useThreadWrote` in `apps/web/src/client/lib/code/use-thread-freshness.ts`, which invalidates the thread's changed files, checkpoints and pull request together. `useReviewFiles` no longer keeps a refresh counter, and `ReviewPanel` no longer watches one to re-read checkpoints and the pull request. `useFileDiffs` keys each diff by its scope, path and file hash only: a save changes the hash, so the saved file's diff is read again and the others are kept. Refresh changes re-reads the file list and the diffs whose content changed, not every open diff.
