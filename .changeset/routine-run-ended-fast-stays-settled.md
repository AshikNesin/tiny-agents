---
"tiny-agents": patch
---

A routine run whose turn ends before its dispatch finishes now keeps its result. `recordAwaiting` in `apps/web/src/server/api/routines/routines.runs.ts` wrote the run back to "awaiting" with no condition, so a turn that ended (and was settled) while its message was still being sent, or a fire retried after its run was settled at boot, left the run showing "awaiting" until the next restart, which then settled it again and could notify twice. It now changes only a run that is still awaiting, and only marks when it was sent on a run that has settled.
