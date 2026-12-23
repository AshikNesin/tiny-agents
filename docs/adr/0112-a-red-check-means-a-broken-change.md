# ADR 0112: A red check means a broken change

- Status: **accepted** (amends [0076](0076-ci-gates-fit-small-runners.md))
- Date: 2026-12-17

## Context

31 of the 40 pull requests merged before 17 Dec 2026 had a failing Tests
run, mostly because a phase ran past its time budget in
`scripts/ci-budget.mjs`, which failed the job. #878 changed only docs and
failed e2e at 282s of 270s. On the owner's Mac, `pnpm test:all` failed 28
tests on a clean main: tests that need GNU or util-linux tools, a test that
read the real login keychain, a time-zone dependence and a few races. Agents
learned to wave off every red check as "fails on main too", so a real
failure looked like noise.

## Decision

- **Over budget is a warning.** `ci-budget.mjs` still prints each phase's
  time against its budget, and past it adds a `::warning::` with both. It
  never fails the job: the job fails only on the command it ran, and the
  per-test vitest and Playwright timeouts catch real hangs.
- **Tests see the time zone CI gives them.** `scripts/vp-test.mjs`, the one
  entry point for every vitest run, runs the client in `TZ=UTC`, the
  runner's zone, and runs the server with no `TZ` at all: the server reads
  `TZ` as the owner's time zone (`ownerTimeZone` in
  `apps/web/src/core-plugins/routines/server/routines.schedule.ts`) and CI sets none,
  so a `TZ` there would configure the app under test, not the clock.
- **A test that needs a tool this machine lacks skips with the reason**,
  through `has()` in `tests/capabilities.ts`, which probes the capability
  (GNU `find -printf`, util-linux `flock`, ...), not the OS name. With `CI`
  set it throws instead, so CI never loses coverage quietly.

## Consequences

- A slowdown shows as a warning on the run, not a red check. Someone has to
  read the warnings to keep CI fast.
- `pnpm test:all` exits 0 on a Mac without GNU tools, with each skipped
  test's reason printed.
