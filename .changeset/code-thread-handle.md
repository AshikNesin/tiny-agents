---
"tiny-agents": patch
---

A Code thread is opened through one handle, `useCodeThread` in `apps/web/src/client/lib/code/use-thread.ts`: it returns the thread's row, its live transcript and the actions (send, stop, rewind with undo, recover, respond, settings, queued messages, jobs) and marks the thread seen. `useThreadRow` there finds a thread's row for the pages that only need to know whether it can open. No visible change.
