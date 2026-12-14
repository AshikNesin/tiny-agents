# ADR 0101: T3 Code work goes to the owner's orchestrator thread

- Status: **accepted** (builds on [0100](0100-code-work-goes-to-t3-code-by-default.md))
- Date: 2026-12-14

## Context

ADR 0100 sends every code change a bot starts to T3 Code, where the worker
launches one T3 Code thread per task. The owner runs a Chief of Staff
thread in T3 Code that does all orchestration: it launches threads in the
right project, opens and merges pull requests and follows up. Threads
tiny-agents launched itself sat outside that workflow.

## Decision

- **A setting names the orchestrator thread.** The T3 Code worker setting
  `t3codeOrchestratorThread` ("Send T3 Code work to orchestrator thread")
  holds a thread id; it is a setting, not a constant, because the thread
  can change. Empty keeps one T3 Code thread per task.
- **Requests are queued, never steered.** `start` sends one self-contained
  message, marked `[tiny-agents request <id>]`, with `mode: "queue"` and an
  `outputSchema`, so each request gets its own structured result and the
  orchestrator's current turn is never interrupted. Stop sends a queued
  `[tiny-agents cancel <id>]`; it never calls `t3_thread_interrupt` on the
  orchestrator. Model switches are skipped.
- **The answer is structured output.** The schema is small and fixed:
  `{ requestId, status: "done" | "failed" | "needs_user", summary, threads:
  [{ link, threadId }], pullRequests: [{ url, state }], question? }`
  (`ORCHESTRATOR_OUTPUT_SCHEMA`, checked with zod). The worker waits on the
  send's run with `t3_thread_wait` and `untilOutput: true`, in short waits
  on each poll, because the orchestrator may answer in a later turn.
- **tiny-agents still opens the pull request.** The message asks the
  orchestrator to push the branch tiny-agents picked and not to open or
  merge a pull request, so the existing review and `autoPublish` flow
  (`finishTurn`) keeps working and no pull request is opened twice. One the
  orchestrator opens anyway is reported in `pullRequests` and linked.
- **A refused request falls back.** When T3 Code refuses the send, the
  task launches its own thread and the bot is told to tell the owner, as in
  ADR 0100. When T3 Code is out of reach, ADR 0100's Native fallback holds.

## Consequences

- The `CodeWorker` contract grows, all optional: `WorkerStart.requester`
  (the bot's name), `WorkerResult.url` (where the work ended up), a `notice`
  from `start`, and `send` may return a new ref so a follow-up is tracked by
  its own run.
- A follow-up while a request runs is answered by the follow-up's output;
  the first run's output is no longer read.
- Who opens the pull request is the cautious choice. If the owner wants the
  orchestrator to open and merge, the message and `finishTurn` change
  together.
