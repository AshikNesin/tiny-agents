---
"tiny-agents": patch
---

Name the running build from `SOURCE_COMMIT` when the build did not know its commit, as on Coolify, so logs carry it and self-heal can tell a new build from the old one (`env.ts`, `entry.node.ts`).
