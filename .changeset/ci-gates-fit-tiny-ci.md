---
"tiny-agents": patch
---

CI's typecheck no longer dies on the tiny-ci runners: the gates run only as many tsc programs at once as fit in the runner's memory, rather than one per thread, and the CI time budgets allow half again on self-hosted runners.
