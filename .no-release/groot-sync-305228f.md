# No release for the kit packages: groot 305228f sync

This branch syncs groot `main` at `305228f`, which is past its 3.8.0 version
bump. The changes under `packages/*`, `tests/`, `.groot/` and `scripts/` are
upstream's, and the kit packages adopt upstream's versions and changelogs
instead of bumping past them, so later version-bump syncs merge cleanly. The
user-facing notes are in `.changeset/groot-sync-305228f.md`, which releases the
app package.

Local adaptations on top of the sync:

- The settings panes keep this app's row design inside groot's new
  `*.internal` modules.
- Groot's lint rule R19 (private modules) is R37 here, because R19 was taken.
- `scripts/build.mjs`, `entry.node.ts` and `App.tsx` already stored compressed
  assets and loaded pages when opened (#692), so groot's versions of those
  are not taken.
- `kit-fixes-pending-groot-upstream.md` is gone: groot has every fix it listed.
