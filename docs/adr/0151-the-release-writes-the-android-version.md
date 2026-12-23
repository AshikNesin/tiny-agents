# ADR 0151: The release writes the Android version

- Status: **accepted**
- Date: 2026-12-23

## Context

A push to main that changes `mobile/android/version.properties` builds the APK
and publishes it. So every Android pull request had to raise `VERSION_CODE`,
and set the version and changelog entry with it. Two pull requests open at the
same time took the same number. Whichever merged second had to be bumped again,
and "Merges with main" failed for that more than for any other reason.

## Decision

**An Android pull request adds one note file in `mobile/.changeset/`.** It is a
changeset, as on the web side, for the one package there, `groot-mobile`. A
change that leaves the app as it was adds an empty one (`---` twice).
`pnpm check:merge-main` fails without a note. It reads the whole folder with
`@changesets/read`, the reader `changeset version` uses, and fails when that
throws or a note names another package, because one bad note would stop the web
release too. A note in a subfolder, which that reader skips, fails as well.

**The "chore: version packages" pull request writes the numbers.** Its command,
`scripts/version-packages.mjs`, runs `changeset version` for the web and then in
`mobile/`, and raises `VERSION_CODE` by one when the Android version moved.
The branch is rebuilt from main on every push, so the next code always follows
the one main has. Merging it changes `version.properties` on main, which
publishes as before.

**`VERSION_CODE` still only goes up.** `pnpm check:merge-main` looks at the
version file as it would be after the merge. It fails when the code is missing
or below main's, which a revert of a release causes, when a second line sets
the version or code, because the build reads the last one, and when either
differs from main's on a branch that uses up no note. The same code as
main's passes, so two Android branches never compete for a number. To release
by hand, run `pnpm changeset:version` on a branch from main (the web changelog
needs `GITHUB_TOKEN`): it uses up the waiting notes, so the gate passes it.

**`release.yml` opens that pull request for Android notes alone too.** The
changesets action looks for notes in one folder, so a second step looks in
`mobile/`. Both steps write the same branch. The second runs last, after the
web tag, because it leaves the checkout on the release branch.

## Alternatives that lost

- **Bump in the publish workflow and push the commit to main.** Every Android
  merge would still reach phones by itself. But a bot would write to main
  directly, which stops working once main requires checks, and the workflow
  would need rules for a failed build after the bump and for a queued run that
  finds nothing left to release.
- **Count commits for `VERSION_CODE`.** No file to edit, but the version name
  and the changelog would still need an owner.
- **Make `mobile/` a package of the web workspace.** One notes folder, but the
  app has its own lockfile and syncs from its own boilerplate.

## Consequences

- A merged Android change waits for the release pull request before it reaches
  phones. For an urgent fix, merge that pull request straight after.
- A revert of the release pull request keeps main's version lines. The notes it
  brings back make the next release, with a higher code.
- Several Android changes ship as one version and one changelog entry each.
