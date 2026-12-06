---
"tiny-agents": minor
---

Features now plug into a small core. Memory, skills, tasks, routines, artifacts, web, sandbox, browser, computer, code, pull requests, reviews and connections each install as a plugin listed in `apps/web/src/server/plugins.ts`, and a plugin can watch or change tool calls, messages, context and model requests, hear every event, add model providers, run a bot from an outside chat, or bring its own harness.

Claude Code is now an opt-in plugin: set `PLUGINS=claude-code` and restart to run bots on your Claude plan. Without it, Settings → Models leaves out the Claude plan kind, a saved Claude plan account says the plugin is off, and the Code page offers no Claude Code harness. Conversations and plan data from before are kept.

The seeded demo user is an admin, as the first user that setup creates is.
