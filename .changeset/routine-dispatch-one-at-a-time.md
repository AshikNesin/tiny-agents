---
"tiny-agents": patch
---

A routine's "Run now" and its scheduled fire no longer start two runs side by side. `dispatchOccurrence` in `apps/web/src/server/api/routines/routines.jobs.ts` checks for a run that is still working before it starts one, but a run only counts as working once its conversation exists and its message is in, so two dispatches arriving together both passed the check and the bot did the work twice. Dispatches of one routine now take turns, so the second sees the first run and follows the routine's usual rule for a run that is still working.
