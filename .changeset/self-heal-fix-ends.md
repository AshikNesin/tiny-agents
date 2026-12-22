---
"tiny-agents": patch
---

A self-heal fix no longer stays open for good in two cases (`self-heal.run.ts`). When T3 Code stays unreachable after the request was sent, the fix now ends at the 6-hour limit like any run that gave no answer. When a fix has several pull requests and they end differently, it ends once none is open: as done if one merged, as failed if all were closed.
