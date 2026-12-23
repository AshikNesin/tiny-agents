# Routine research

This folder holds the research done on 2026-12-12 into rebuilding the routine primitive. ADR 0086 (`docs/adr/0086-routines-run-on-a-one-minute-tick-and-post-into-the-chat.md`) records what was built. Where the two differ, the ADR is the current decision.

| File                                                                                 | What it is                                                                                 |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| [rebuild-design.md](rebuild-design.md)                                               | The report: the recommended design, built around runs that never call a model. Start here. |
| [notes/current-implementation.md](notes/current-implementation.md)                   | How routines worked in tiny-agents before the rebuild.                                     |
| [notes/hosted-products-ux.md](notes/hosted-products-ux.md)                           | How hosted products present scheduled, recurring and event-triggered agent work.           |
| [notes/openclaw.md](notes/openclaw.md)                                               | OpenClaw's automation primitives: cron, heartbeat, hooks, webhooks, standing orders.       |
| [notes/other-open-source-assistants.md](notes/other-open-source-assistants.md)       | The same in other open-source personal assistants.                                         |
| [notes/token-efficiency-and-scheduling.md](notes/token-efficiency-and-scheduling.md) | Token costs and scheduling reliability for unattended, recurring runs.                     |

The notes are research records from that date. The files they cite are named as they were then, and their facts about outside projects are not kept up to date.
