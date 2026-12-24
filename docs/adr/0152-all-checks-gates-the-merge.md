# ADR 0152: `All checks` gates the merge

- Status: **accepted**
- Date: 2026-12-23

## Context

The owner declined branch protection on `main` on 26 Nov 2026 (#580), and no
ADR recorded it. Of the 101 pull requests merged from 15 to 23 Dec, 78 merged
while Tests was still running, and 32 of those runs then failed. Tests was red
on 52 of 107 pushes to `main`. Agents spent their next task explaining a red
check that was not theirs, or repairing it
(`docs/research-notes/agent-pitfalls-2026-12-23/evidence/pr-reviews.md`).

The Tests workflow said a merge queue ran every pull request and that both of
its jobs were required. Neither was true. The "Protect main" ruleset names no
target branch, so it protects nothing. And the Mobile workflow only ran when
`mobile/` changed: had it been required, every other pull request would have
waited forever for a check that never reported.

## Decision

**This reverses the 26 Nov decision.** A pull request merges only when the
check `All checks` is green at its head.

**One check speaks for all of CI.** `All checks` is the last job of
`.github/workflows/test.yml`. It needs every other job and passes only when
each one succeeded: a failed, cancelled or skipped job fails it. The ruleset
holds one name, so changing the jobs never changes a setting. It runs with
`if: always()`, because GitHub counts a skipped required check as passed.

**Tests calls the Mobile workflow on every run.** `needs` cannot reach into
another workflow. Mobile's first job looks at the changed paths, the same ones
its trigger listed, and skips the rest when none changed. When it cannot tell,
it runs them.

**`pnpm check:coverage` fails when a job is left out** of `All checks`, or when
that job is renamed or can be skipped.

**A lost runner blocks the merge.** `tiny-ci` machines sometimes drop a job
("lost communication"), and `All checks` is then red, because nobody knows what
the job would have found. Choose "Re-run failed jobs" on the run's page in the
Actions tab. It runs the lost job and `All checks` again at the same commit.
Nothing retries by itself: a retry would also hide a test that fails sometimes.

**Agents arm auto-merge**, so "merge it" is still said once.

## Consequences

- The owner has to turn this on: the repository settings are out of an agent's
  reach. Until then only `AGENTS.md` asks for it.
- A merge takes as long as CI, about 11 minutes, plus two short jobs that each
  wait for a runner. When `tiny-ci` is down, nothing merges.
- Commits can no longer be pushed straight to `main`. The ruleset's bypass list
  stays empty, because agents may act with the owner's account.
- The checks run on the pull request merged with `main` as it was then. Two
  pull requests that only break together can still turn `main` red.
- GitHub holds back the workflows of a pull request its own bot opened, such as
  "chore: version packages", until someone presses "Approve workflows to run".
- A pull request from a fork never turns green, because `CI` does not run a
  fork's code on our runners. Someone pushes the branch here instead.
- React Doctor stays advisory and outside the check.

## Alternatives considered

- **Require each job by name.** Every change to the matrix would need a matching
  change in the settings, and Mobile would still have to report on every pull
  request.
- **A merge queue.** It tests the merged result, but runs CI once more for each
  merge, and `tiny-ci` has no room for that.
- **Require branches to be up to date.** Each merge would send every other open
  pull request through CI again.
