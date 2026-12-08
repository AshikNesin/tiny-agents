---
"tiny-agents": patch
---

A one-time routine now runs at its time even while a "Run now" of it is still working. `dispatchOccurrence` in `apps/web/src/server/api/routines/routines.jobs.ts` skips a slot when an earlier run is still busy, which suits a repeating routine (the next slot comes soon). For a one-time routine that slot was the only one: it was recorded as missed, the routine was switched off, and it showed as done without ever running. The skip now applies to repeating routines only.
