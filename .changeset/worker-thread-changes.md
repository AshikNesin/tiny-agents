---
"tiny-agents": patch
---

Changes and Files work for T3 Code and other outside-worker threads. They used to say "Its worktree went when the thread was archived", because these threads never had a worktree here. They now show the branch the worker pushed to GitHub, read-only, and say when the worker has not pushed it yet. The terminal and file editing say the worker works on its own machine.
