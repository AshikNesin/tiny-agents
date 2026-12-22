---
"tiny-agents": minor
---

Log every failed bot turn, whichever conversation it ran in, and send crash logs before the process exits (`bots.settled.ts`, `lifecycle.ts`). Exported logs carry the build as `service.version` (`log-export.ts`).
