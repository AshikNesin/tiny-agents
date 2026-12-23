---
"tiny-agents": minor
"@groot/web": minor
"@tiny-agents/agent": minor
---

Routines, tasks, T3 Code and self-heal define their own notifications and give them to the core through one slot (ADR 0142). The Assistants, T3 Code and My Chrome settings cards are slot gifts too, so they sit above their sections' own rows. The `vault` tool is removed: its fill, request and capture actions never had anything behind them, and `vault_list`, `browser_fill_secret`, `computer_fill_secret`, `request_credentials` and `browser_save_secret` do each job. The hand-over box on Tasks uses the composer's suggestion menu. An owner plugin that imports `~/server/api/notifications/notifications.events` or `notifications.wiring` for a plugin's event must import that plugin's own notifications file.
