# ADR 0057: Code drops Shelley; Native and Claude Code are the harnesses

- Status: **reverted** by the move to T3 Code only ([Code](../features/code.md)); before that accepted (supersedes [0009](0009-shelley-is-the-coding-agent.md); amends [0011](0011-code-harness-adapters.md)); Claude Code as a harness superseded by
  [0102](0102-remove-claude-and-amp.md)
- Date: 2026-11-30

## Context

Code started as a client of Shelley's API (ADR 0009) and grew a harness
contract (ADR 0011), then Claude Code (ADR 0012) and the native harness on
the bots' agent runtime (ADR 0020). Shelley was the only harness that needed
a server of its own (`SHELLEY_URL`), and it carried the largest driver, its
own wire format, a fake server for tests, an install in the sandbox image and
a keyless binary for verify runs. Native runs wherever a sandbox does, and
Claude Code covers the owner's Claude plan, so Shelley no longer added a
capability the owner used.

## Decision

Remove the Shelley harness. Code's harnesses are Native (`pi`) and Claude
Code (`claude-code`), both behind the same contract.

- Bots' `code_*` tools turn on with a sandbox or the Claude plan, and a
  hand-off goes to the named harness, else the project's default, else
  Native, else the first one configured. The `shelley_start` and
  `shelley_send` aliases are gone.
- `SHELLEY_URL` is no longer read. The sandbox image no longer installs or
  starts Shelley.
- Stored data stays readable: old migrations are untouched, a chat's old
  Shelley hand-off cards still render (`tool-call-row.ts`), and the push
  event keeps its `shelley.update` id so saved notification settings hold.

## Consequences

- About 2,300 lines of driver code and its fake server leave the repo.
- Threads that lived in a Shelley server no longer show in Code; they stay in
  Shelley's own UI.
- Native lacks some things Shelley had: thread search, delete, changing a
  thread's folder, subagents, retry and resume after a failed turn, and
  composer uploads and `@` file search (Claude Code has those two). Add them
  to Native when they are missed.
