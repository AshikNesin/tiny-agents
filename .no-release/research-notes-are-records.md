# No release: research notes are records, in a groot-owned script

`scripts/check-doc-refs.mjs` arrives by groot sync. It now checks only the
links of a doc under `docs/research-notes/`, as it already did for
`docs/adr/`, so the routine research could move from `reports/` and
`research_notes/` at the root to `docs/research-notes/routines/`. Those notes
name files as they were on 2026-12-12.

It must be ported to groot (`pnpm groot:upstream`) so the next
`pnpm groot:sync` does not revert it. Nothing an owner sees changes.
