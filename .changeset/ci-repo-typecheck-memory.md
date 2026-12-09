---
"tiny-agents": patch
---

The repo-typecheck tests no longer die on the tiny-ci runners: each copies the repo and typechecks it (about 2.5 GB), and they now run only as many at once as fit in the runner's memory, rather than all at once.
