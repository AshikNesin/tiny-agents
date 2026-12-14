---
"tiny-agents": minor
"@tiny-agents/agent": patch
---

When T3 Code is set up and reachable, every code change a bot starts now runs there, from a chat, a routine, a project chat or a task, instead of only complex ones. Native is the fallback: when T3 Code cannot be reached, the change runs here and the bot tells you so. A task's "Code runs" setting now reads Default (T3 Code), Here or T3 Code; choose Here to keep that task's code on this server. The worker is picked by `harnessFor` in `apps/web/src/server/api/code/code.bots.ts`.
