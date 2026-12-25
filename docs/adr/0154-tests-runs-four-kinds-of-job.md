# ADR 0154: Tests runs four kinds of job side by side, not two parts in sequence

- Status: **accepted**
- Date: 2026-12-26

## Context

Since #754 the Tests workflow has been two jobs, CI (1/2) and CI (2/2), each
on one runner, on the grounds that "the runner pool runs two at a time, and
every extra job pays its own setup". Part 1 ran lint, typecheck and the gates
and then its half of every suite; part 2 ran the secret scan, the build, the
pruned boot and the layout scan, then the other half. Each part ran its phases
one after another, so a pull request waited on setup, then on build and
layout, before its first test, and its e2e shard ran last, after the server
and client suites had had the CPUs to themselves.

Two things changed. The pool is larger: over the three days to 26 Dec 2026,
`tiny-ci` ran up to eight jobs at once and `instabox-medium` five, so a job no
longer queues behind another. And setup no longer costs what it did: with the
dependencies and Chromium installed from their registries (ADR 0153) a job's
setup is 150 to 210 s on an arm64 runner and about 130 s on an x64 one,
against 293 to 564 s for the two cache restores on arm64.

On 26 Dec 2026 a pull request took 11 to 12 minutes on arm64 and 8 on x64; a
push to `main`, with every test, 16 to 18 on either. In a push, part 2 spent
about 960 s in phases after setup: layout 110 s, server 270 s, client 215 s,
repo-typecheck 78 s and e2e 216 s, in that order. The e2e shard ran one
browser at a time, waiting on the dev server, with nine of ten CPUs idle.

## Decision

`Tests` has four kinds of job, each on its own runner and each paying its own
setup:

- **Static**: lint, typecheck and the gates. No browser.
- **Build**: the secret scan, the migrations, the build, the pruned production
  boot and the layout scan.
- **Tests i/2**: shard i of the server, client and repo-typecheck suites.
- **E2E i/2**: shard i of the Playwright suite, beside the Tests shards rather
  than after them.

`All checks` needs all four and the Mobile workflow, as before (ADR 0152).
Every job runs on every event: a job skipped by an `if` would fail `All
checks`, which counts a skipped job as not succeeded. The shards stay at two.
`scripts/lib/workflow-coverage.ts` holds the file to the same rules as before,
and a test in `tests/server/checks/workflow-coverage.test.ts` holds the
browser off Static and the e2e shards in jobs of their own.

## Consequences

- The phases overlap. On a 10-CPU runner a push's critical path is the Tests
  shard (setup, then about 280 s of suites), about 8 minutes against 16 to 18;
  a pull request's is its longest of Static, Build and E2E, about 6 minutes
  against 11 to 12.
- A run pays six setups instead of two. At about 190 s each on arm64 that is
  about 1,140 s of runner time, what the two setups it replaces cost there (400 s
  each, plus 150 s of cache save); on x64 it is about 550 s more than the two
  it replaces. On a pull request whose diff reaches few tests, two of the six
  jobs do seconds of work after their setup: the price of the push that needs
  them all.
- Static downloads no Chromium, which nothing in it launches.
- A lost runner fails `All checks` as before; "Re-run failed jobs" now re-runs
  one kind of job, not a half of everything.
- `scripts/ci-budget.mjs` keeps one budget per phase, and each job checks the
  phases it owns. The setup budget is checked six times a run.
- The x64 machines (2 CPUs, 4 GB; ADR 0076) remain the slow end. Static takes
  250 s there where it takes 25 s on arm64, and a Tests shard about 600 s
  against 280. More shards would cut that further at one more setup each;
  that is a follow-up with its own trade, since three quarters of runs are
  pull requests that would pay for them and gain nothing.

## Alternatives considered

- **E2E inside the Tests shards, as before, run in the background beside the
  vitest suites.** One setup fewer per shard. But the dev server and a browser
  compete with ten vitest workers for the CPUs, a hang has two owners, and the
  budget of neither phase can time the other's. Its own job costs one setup
  and none of that.
- **Four shards of each suite.** Halves the Tests shard on a push and does
  nothing for a pull request, whose selected tests fit one shard, while every
  pull request pays two more setups. Worth its own decision once the pool's
  label tells a 2-CPU machine from a 10-CPU one.
- **Conditional jobs** that skip E2E on a pull request that touches no app
  code. A skipped job fails `All checks` by design (ADR 0152), so the skip
  has to be a step in a job that still runs and reports.
