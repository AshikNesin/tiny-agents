---
"@tiny-agents/code": patch
---

The Native and Claude Code drivers keep their threads in one shared thread book (`packages/code/src/server/book.ts`) instead of two hand-written copies. Claude Code now logs a thread's failed index write, as Native did, and stops tracking a new thread whose first message could not be sent.
