# No release: verify journeys take their dates from the frozen clock

Lint rule R30 (`repo/journey-clock`) fails a verify journey that builds a date with `new Date()` in place of `now()`, which follows `TA_VERIFY_FIXED_NOW`. The Code journey's inbox fixture was the last one left. The change touches `scripts/`, `.agents/` and `docs/reference/rules.md` only.
