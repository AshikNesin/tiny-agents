---
"tiny-agents": patch
---

Deleting a Code thread now also deletes its checkpoints, review drafts and viewed-file marks, which used to stay behind. `deleteCodeThread` in `code.lifecycle.ts` clears every table in `THREAD_ROWS_DELETED_WITH_IT`. A test fails when a Code table gains a `thread_id` column without being added to that list, to `THREAD_ROWS_THAT_OUTLIVE_IT`, or to a cascade.
