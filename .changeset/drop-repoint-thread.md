---
"tiny-agents": patch
---

`repointThread` in `code.threads.ts` is removed. Only a test called it; rewind replaces a thread's conversation in its own transaction (`code.rewind.ts`), and the rewind route tests cover the same behaviour. No visible change.
