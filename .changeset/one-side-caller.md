---
"tiny-agents": patch
---

The App root holds the side caller once, as `sideCaller` in `apps/web/src/server/app-root.ts`, set where `entry.node.ts` creates it. Chat titles, the weekly memory tidy, Code thread and pull request titles, and Code composer suggestions all read it. `setChatTitler`, `setMemoryTidier`, `setCodeBranchNamer` and the "chat titles" lifecycle step are gone.
