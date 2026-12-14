---
"tiny-agents": minor
"@tiny-agents/agent": minor
"@tiny-agents/code": minor
"@tiny-agents/models": minor
"@tiny-agents/plugin": minor
---

Claude subscription support and the Amp worker are gone. Bots no longer answer on a Claude Pro or Max plan: the Claude plan account kind, its card in Settings, Models, and the Claude worker on the sandbox are removed, and bots answer through pi on a provider account. The Code page no longer offers Claude Code or Amp as coding agents; code runs in T3 Code or Native. Existing data is moved by `apps/web/drizzle/0061_remove_claude_and_amp.sql`: a bot on a Claude plan model has no model and answers on the default one, a project whose default agent was Claude Code or Amp gets Native, the saved Amp token and each project's Amp project are deleted, and old Claude Code and Amp threads still list but say their coding agent is not connected. The `PLUGINS` variable is no longer read. ADR 0102 records the decision.
