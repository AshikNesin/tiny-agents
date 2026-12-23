---
"tiny-agents": patch
"@groot/web": patch
"@tiny-agents/agent": patch
"@tiny-agents/browser-sdk": patch
"@tiny-agents/computer-sdk": patch
---

Tidying with nothing new on screen. A plugin now keeps the code only it uses
in its own folder (ADR 0143), and the browser and computer session files sit
with the live-view routes. If you wrote your own plugin and it imports
`~/shared/task-protocol`, `~/shared/task-report`, `~/shared/brief`,
`~/shared/handoff-link`, `~/shared/routines-schedule`,
`~/shared/machines/routine` or a `~/server/api/bots/browser…` or
`computer.sessions` path, it must import the new path or it will not load.
