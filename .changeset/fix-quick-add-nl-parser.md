---
"tiny-agents": patch
---

Quick-add to-dos on Home (`parseQuickTask` in `apps/web/src/client/lib/task-quick-add.ts`) now handle punctuation around dates, times, and natural-language priorities (such as `tomorrow at 5pm`, `next friday 9am`, `in 2 hours`, `dec 20 at noon`, `high/medium/low priority`, and `urgent`), and tidy leftover separators from the task title.
