---
"@tiny-agents/agent": minor
"@tiny-agents/plugin": minor
"tiny-agents": minor
---

Routines run on a one-minute tick over `next_run_at` instead of a chain of jobs, and post into the bot's chat (ADR 0086; `apps/web/src/server/api/routines/routines.tick.ts`, `routines.fire.ts`). A routine either says its prompt (no model call) or asks the bot, whose final reply lands in the chat; a reply of `NOTHING_NEW` posts nothing. A routine can watch a URL and runs only when it changed, has its own time zone (existing routines keep Asia/Kolkata), can end after a number of runs or on a date, and pauses after three troubled runs in a row. Created from a chat, an `ask` routine runs once as a test and later runs may use only the tools the test used. The plugin channel gains `post` and `startUnattended` (`packages/plugin/src/index.ts`). Migrations 0051 and 0052 drop the job-chain columns and add the new ones.
