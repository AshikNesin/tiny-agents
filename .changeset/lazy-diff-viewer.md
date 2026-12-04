---
"tiny-agents": patch
---

The web app loads the diff viewer, the Files pane and the PR review page only when they open, and it keeps the animation library in one shared chunk. The first page load drops from about 870 KB to about 770 KB with brotli.
