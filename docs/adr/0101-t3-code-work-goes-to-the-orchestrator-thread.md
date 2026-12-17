# ADR 0101: T3 Code work goes to the owner's orchestrator thread

- Status: **accepted**, the orchestrator thread is now the only path: the thread per task, the Native fallback and the branch tiny-agents picked are removed by the move to T3 Code only ([Code](../features/code.md)) (builds on 0100, removed in d46b2002); amended by [0113](0113-a-coding-result-is-checked-against-github.md): GitHub gives each pull request's state, a stop is steered, and a turn without output is waiting, not lost; amended by [0114](0114-coding-work-can-run-in-the-sandbox.md): the sandbox is a second worker, used when asked or when T3 Code cannot take the work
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
- **The orchestrator owns pull requests and merges.** The message asks it to
  open the pull request for the branch tiny-agents picked and merge it per
  the owner's merge rules, and to list every pull request with its state.
  The worker returns them as `WorkerResult.workerPullRequests`; for such a
  thread `finishTurn` opens none (no `autoPublish`, no branch check) and
  records each one in the project's repository on the thread
  (`recordWorkerPull`), so the Code list and the task still show them.
  Without an orchestrator thread, tiny-agents opens the pull request as
  before.
- **A refused request falls back.** When T3 Code refuses the send, the
  task launches its own thread and the bot is told to tell the owner, as in
  ADR 0100. When T3 Code is out of reach, ADR 0100's Native fallback holds.

## Consequences

- The `CodeWorker` contract grows, all optional: `WorkerStart.requester`
  (the bot's name), `WorkerResult.url` (where the work ended up),
  `WorkerResult.workerPullRequests` (the worker owns these pull requests), a
  `notice` from `start`, and `send` may return a new ref so a follow-up is
  tracked by its own run.
- A follow-up while a request runs is answered by the follow-up's output;
  the first run's output is no longer read.
- tiny-agents' own pull request review, autofix and yolo merge do not run
  for these threads unless the owner turns them on for a linked pull
  request; merging follows the orchestrator's rules.
