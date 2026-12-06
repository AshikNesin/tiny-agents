---
"tiny-agents": patch
---

One hook, `useThreadFreshness` in `apps/web/src/client/lib/code/use-thread-freshness.ts`, decides when a Code thread's panes re-read their data; the panes no longer take a refresh key. The Files pane now re-reads once the files stop changing instead of on every write. Thread and pane query keys come from `codeKeys` in `apps/web/src/client/lib/code/keys.ts`. See ADR 0065.
