---
"tiny-agents": patch
---

The markdown renderer now loads beside the app instead of before it, so the first page load is smaller. The Docker image leaves out the Sentry CLI and the better-sqlite3 source and other-platform binaries, which the server never uses.
