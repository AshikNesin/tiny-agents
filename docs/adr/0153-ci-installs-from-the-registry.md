# ADR 0153: CI installs dependencies and Chromium from their registries, not the Actions cache

- Status: **accepted**
- Date: 2026-12-26

## Context

`tiny-ci` is two kinds of machine behind one label. Its x64 machines are 2
CPUs, 4 GB and 2 GB of free disk; its arm64 machines (Linux VMs on Mac minis)
are 10 CPUs, 16 GB and 110 GB free. Both pull GitHub's Actions cache at the
speed the machine's network allows, and on arm64 that is 1 to 3 MB/s.

Every job of the Tests workflow restored two caches before it did any work:
`node_modules` or the pnpm store (about 200 MB), and Playwright's Chromium
(282 MB). Measured on 25 and 26 Dec 2026, over the 50 CI jobs of 25 runs:

|                       | x64 (15 jobs) | arm64 (35 jobs) |
| --------------------- | ------------- | --------------- |
| Setup, cache hit      | 53 to 109 s   | 293 to 564 s    |
| Post step, cache save | 44 to 133 s   | 69 to 305 s     |

On 70 percent of jobs, setup was 55 to 65 percent of the whole job, and the
setup budget in `scripts/ci-budget.mjs` (113 s on a self-hosted runner) was
over on every arm64 job. A pull request took 11 to 12 minutes on arm64 and 8
on x64; a push to `main`, with every test, 16 to 18.

The same two things install from their registries in far less time. On an
arm64 runner with a cold cache (runs 51304319413 and 51453063431, the two
pull requests that changed the lockfile), `pnpm install --frozen-lockfile`
took 25 to 52 s for 958 packages, and `playwright install chromium` 42 to 81 s
for Chrome for Testing and its headless shell from cdn.playwright.dev: 95 to
135 s, where the warm restore of the same bytes took 230 to 520 s. The arm64
machines reach the npm registry and the Playwright CDN at 2.5 to 5 MB/s; only
the path to the cache backend is slow. A cold run also pays nothing in the
Post step, where a save of both caches took up to 305 s more.

## Decision

`.github/actions/setup` installs the dependencies with pnpm and Playwright's
Chromium with `playwright install` on every run, on every runner. It restores
no dependency or browser cache and saves none. `actions/setup-node` keeps its
package-manager cache off. The one cache left is the CI tools (ripgrep and
gitleaks, 9 MB), which still pays for its lookup on every machine.

The setup budget is 150 s (`SETUP_BUDGET` in `scripts/ci-budget.mjs`), 225 s
on a self-hosted runner. The cold allowance covers a CI tools miss alone.

## Consequences

- A job's setup no longer depends on which machine the pool hands out, or on
  whether the last push changed the lockfile. On arm64 it is 150 to 210 s
  (186 s and 205 s on the first run of #1018, with a 39 s checkout and a cold
  Node tool cache), against 293 to 564 s before. On x64, not yet measured: its
  restore was fast, so the install costs about what the restore did, and the
  Post step goes.
- Every job installs, where a cache hit used to link in 5 s. On arm64 the
  first run of #1018 saved 360 s per job in setup and the Post step (564 s and
  305 s at the worst before, 205 s and 0 s after).
- A job pays the install before any phase runs, so splitting the workflow into
  more, smaller jobs (each with its own setup) costs about three runner
  minutes per job on arm64, against seven to fourteen before.
- The npm registry and cdn.playwright.dev become dependencies of every run, as
  the cache backend was. pnpm retries a failed fetch; `playwright install`
  fails the job, as a cache miss did.
- The cache save of a lockfile change no longer uploads 480 MB from the first
  job to finish, so a pull request that bumps a dependency runs like any
  other.
- A faster setup needs a warmer machine: the pnpm store and Chromium baked
  into the runner image, or a mirror on the runner's own network. That is the
  pool's to do, not this repository's.

## Alternatives considered

- **Keep the cache on x64 and install on arm64.** Two paths through one
  action, chosen by `runner.arch`, for a cache that on x64 saves about what
  the Post step costs. Not worth the branch.
- **Concurrent restores.** Two `actions/cache` steps cannot run at once in a
  job, and the arm64 path is slow per stream and in aggregate: the two parts
  of a run restored at the same speed alone as together.
- **Pin the workflow to x64 runners.** The x64 machines are the 2 CPU, 4 GB
  ones (ADR 0076), where every compute phase is four to five times slower.
  The pool has one label.
