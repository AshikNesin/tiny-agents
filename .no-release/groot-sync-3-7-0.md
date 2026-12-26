# No release for the kit packages: groot 3.7.0 sync

This branch syncs groot 3.7.0. The changes under `packages/*`, `tests/`,
`.groot/`, the configs and the docs are upstream's, and the kit packages adopt
upstream's versions and changelogs (`@groot/ai`, `@groot/core`, `@groot/jobs`,
`@groot/shell`, `@groot/ui`) instead of bumping past them, so later
version-bump syncs merge cleanly. Bumping them here would put tiny-agents'
kit versions ahead of groot's again, the cause of this sync's CHANGELOG and
package.json conflicts.

Two app files were touched by this repo's own gates, not by upstream:
`ResizablePane.tsx` moved from `role="separator"` to `role="slider"` for the
new vite-plus jsx-a11y rules (the handle already had the slider keyboard
contract and value attributes), and `ToolRow.tsx` / `routes.ts` were
reformatted by `vp check --fix`. The user-facing notes are in
`.changeset/groot-sync-3-7-0.md`, which releases the app package.
