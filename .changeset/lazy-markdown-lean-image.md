---
"tiny-agents": patch
---

The markdown renderer now loads after the first page paint, so the first page load is smaller. The Docker image leaves out the Sentry CLI and the better-sqlite3 source and other-platform binaries, which the server never uses.
