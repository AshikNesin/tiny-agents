---
"tiny-agents": patch
---

The Terminal, Computer and Browser pages, when the sandbox is not set up, now offer an "Open Features settings" button instead of only naming Settings → Features. Code's Review panel and Files pane read files on a macOS host too (a local sandbox): the worktree reads used GNU-only `stat -c` and `realpath -e`, so a diff showed an empty file and Files could not open one.
