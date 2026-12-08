---
"tiny-agents": patch
---

Deleting a Code thread now also deletes the rows it owns, which used to stay behind. The tables are listed in `THREAD_ROWS_DELETED_WITH_IT` in `code.lifecycle.ts`.
