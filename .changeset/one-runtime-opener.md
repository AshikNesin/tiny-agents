---
"tiny-agents": patch
---

The server opens its agent runtime through one `openAgentRuntime` in `apps/web/src/server/api/bots/bots.runtime.ts`, which takes a required `models: "live" | "scripted"`. The scripted model that e2e runs, demos and tests use (`TINY_AGENTS_FAUX=1`) moved to `bots.scripted-model.ts`. A scripted runtime still runs without auto-review, since the scripted model cannot classify a tool call; every caller now says so.
