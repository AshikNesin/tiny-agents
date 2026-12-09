---
"tiny-agents": patch
---

CI fits the tiny-ci runners (4 vCPU, 8 GB, no swap). The static gates and the server test workers now run as many at once as memory allows, not one per CPU (`scripts/lib/parallelism.mjs`), the typecheck gets a 4 GB heap, the setup adds 4 GB of swap on runners under 12 GB and prints each runner's CPUs, memory and disk, and the phase budgets in `scripts/ci-budget.mjs` fit the slower machines. The Android app builds again: `LiveViewModel` lacked its `HIDE_GRACE_MS` constant. The endpoint-types test now fails with a clear message when tsc is killed, instead of reporting that no type errors were found.
