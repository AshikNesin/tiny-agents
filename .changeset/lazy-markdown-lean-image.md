---
"tiny-agents": patch
---

The markdown renderer now loads beside the app instead of before it, so the first page load is smaller. The Docker image leaves out the Sentry CLI and the better-sqlite3 source and other-platform binaries, which the server never uses.

A bot's click now follows a new tab that the page opens late, for example after a slow click handler, instead of staying on the old tab.
