---
"tiny-agents": patch
---

The web app loads the diff viewer, the Files pane and the PR review page only when they open, and it keeps the animation library in one shared chunk, so the first page load is smaller.
