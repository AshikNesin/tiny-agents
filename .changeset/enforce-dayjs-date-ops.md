---
"tiny-agents": patch
---

Enforce using `dayjs` for date and time manipulation, calendar arithmetic, and part extraction via lint rule `R32` (`repo/no-manual-date-ops` in `scripts/lint/repo-plugin.mjs` and `scripts/lint/boundaries.ts`), and refactor existing manual `Date` arithmetic in `apps/web/src/` to `dayjs`.
