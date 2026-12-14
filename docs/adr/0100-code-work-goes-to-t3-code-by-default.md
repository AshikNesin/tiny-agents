# ADR 0100: Code work goes to T3 Code by default

- Status: **reverted** by the move to T3 Code only ([Code](../features/code.md)); before that accepted (amends [0088](0088-a-task-is-handed-work-with-its-own-thread.md)
  and [0095](0095-one-unit-of-work.md))
- Date: 2026-12-14

## Context

ADR 0088 had a task's bot keep small, clear changes on the default worker
(Native) and send complex work to T3 Code when it was connected. ADR 0095
added a per-task engine (`auto`, `here`, `t3`) and kept it as guidance in
the task's prompt, so the bot judged what was "complex". The owner now
wants every code change in T3 Code, with Native only as the fallback, and
the same default in chats, routines and project chats, not just tasks.

## Decision

- **T3 Code is the default worker.** When `code_start` names no worker,
  `harnessFor` in `code.bots.ts` picks T3 Code (`PREFERRED_WORKER`) when it
  is set up and reachable. `preferredWorker()` answers whether it is. The
  workers list in the bot's prompt marks it as the default, so every
  conversation that calls `code_start` gets it: chats, routines, project
  chats and tasks.
- **Native is the fallback.** When T3 Code cannot be reached, the worker is
  the project's default agent, else Native (`FALLBACK_WORKER`), else the
  first worker that is set up. If T3 Code is set up but out of reach,
  `code_start`'s answer carries a `notice` telling the bot to tell the
  owner the change ran here instead.
- **The task's engine is applied in code.** `code_start` reads the task's
  `code_engine` by its conversation (`codeEngineOf`). `here` picks the
  fallback worker on purpose; `auto` and `t3` pick T3 Code when reachable.
  A worker the bot names still wins. The prompt (`codeGuidance` in
  `tasks.work.ts`) says the same and no longer asks the bot to judge size.
- `auto` is shown as **Default (T3 Code)** on the task page and on Android.

## Consequences

- A project's default agent no longer decides where a bot's code runs while
  T3 Code is reachable; it still picks the agent for threads the owner
  starts, and the fallback when T3 Code is out of reach.
- Without T3 Code set up, nothing changes: work runs on the project's
  default agent or Native, with no notice.
- `auto` and `t3` now behave the same in code; they differ only in the
  prompt telling the bot the owner asked for T3 Code.
