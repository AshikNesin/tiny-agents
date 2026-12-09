# ADR 0076: CI gates fit the small tiny-ci runners

- Status: **accepted**
- Date: 2026-12-09

## Context

The Tests workflow runs on `tiny-ci`: small self-hosted exe.dev VMs with 2
threads. `scripts/gates.mjs` ran the typecheck gates as many at a time as there
are threads, so tsc for the server and the client ran together. Measured cold
on 9 Dec 2026, their heaps were 2.0 GB and 1.6 GB (e2e 0.95 GB, kit 0.57 GB).
On the runner the kernel killed both (exit 137) and the typecheck job failed
without reporting a type error.

The budgets in `scripts/ci-budget.mjs` were set on GitHub's 4-thread runners.
On tiny-ci, warm setup took 55s of 40s and the client tests 69 to 73s of 60s.
Cold typecheck took 25s of 20s even on a GitHub runner, and run one at a time it
takes about 28s cold and 6s warm on 4 threads.

## Decision

- **Each gate declares the memory it needs** (`gib`, default 0.25). The gate
  pool starts a gate only while the running gates' total fits in 75% of the
  machine's memory; one gate always runs. A large runner still runs every
  typecheck at once.
- **The repo-typecheck tests run only as many at once as fit** in memory, at
  3 GB each (`parallelism` in `scripts/lib/parallelism.mjs`), one file at a time. One run of
  `check-typecheck-coverage.ts` peaked at 2.5 GB, and three at once were killed
  on tiny-ci. Their budget is 90s, since on tiny-ci they now run in turn.
- **Budgets scale by 1.5 on self-hosted runners** (`RUNNER_ENVIRONMENT`), and
  the verdict line names the scaled budget.
- **Base budgets come from the tiny-ci runs** (#754), and the cold typecheck
  budget is 70s and the server budget 130s: on a 4-vCPU tiny-ci runner, with
  the gates weighed by memory, a cold typecheck took 93s and the full server
  suite 177s on 9 Dec 2026 (run 48350772127).

## Consequences

- A new heavy gate needs a `gib` estimate, or it is weighed as a light one.
- On tiny-ci, typecheck takes longer: its gates run in turn rather than in
  parallel.
- A slowdown of up to half its budget goes unflagged on self-hosted runners.
