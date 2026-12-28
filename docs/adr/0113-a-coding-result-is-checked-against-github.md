# ADR 0113: A coding result is checked against GitHub, and every hand-off ends

- Status: **accepted** (amends [0101](0101-t3-code-work-goes-to-the-orchestrator-thread.md)); amended by [0114](0114-coding-work-can-run-in-the-sandbox.md): the sandbox worker writes its `WorkerReport` onto its run, and tiny-agents opens that run's pull request; amended by [0158](0158-a-hand-off-that-timed-out-does-not-ask-the-owner.md): a run with no answer by its deadline, and an unsent hand-off past it, become `failed`
- Date: 2026-12-17

## Context

A bot hands coding work to the owner's T3 Code orchestrator thread
([Code](../features/code.md)). The app relayed whatever the orchestrator
wrote about itself: a status, a summary and each pull request's state. Nothing
was checked, so "done, merged" could reach the chat while CI was red or the
pull request was still open. The watch could also hang. It read open runs one
after another with no timeout on the MCP fetch, and a run had no age limit. A
hand-off that T3 Code missed while it was down stayed unsent for good.

ADR 0101 also read a turn that ended without output as a lost result. A probe
against a real T3 Code says otherwise. It used a scratch thread: a turn told
not to submit, then a later turn that submitted. `t3_thread_wait` with
`untilOutput: true` answered `timedOut: true` for the finished turn, and then
returned the later turn's output for the first run.

## Decision

- **GitHub is the source of a pull request's state.** The orchestrator's
  schema drops `state` per pull request. It says only `merged: true` when it
  merged the pull request or set it to auto-merge, and it may list the
  `checks` it ran. Both are claims. When a run settles, the server reads each
  pull request with `gh pr view <url> --json
  state,isDraft,mergedAt,headRefOid,statusCheckRollup,autoMergeRequest`. It
  runs `gh` in the owner's sandbox, where `gh` is signed in. The watch reads
  through a `PullReader` port (`handoffs.verify.ts`), and tests pass a fake.
- **The rules** (`verifyReport`). A `done` with red CI, or a pull request
  claimed merged that GitHub does not show merged, becomes `needs_user` with
  a one-line reason. Pending CI or armed auto-merge keeps the run open, and
  the watch reads GitHub again every `RECHECK_MS`. When GitHub cannot be read, the
  status stands, the card says "CI not checked: reason", and green is never
  claimed.
- **The result shape belongs to no worker.** `WorkerReport` and
  `HandoffVerification` (`apps/web/src/shared/api/handoff-result.ts`) are
  what any worker writes and what the app checks. T3 Code's output maps into
  a `WorkerReport`. While GitHub settles, the report waits on the run
  (`handoff_runs.report`), so T3 Code is not read again.
- **Every run has a deadline**, `RUN_DEADLINE_MS` (6h) from when it was
  sent. Past it, a run with no answer becomes `needs_user` ("No answer from T3
  Code in 6h."), and pending CI becomes `needs_user` with its real state. A
  turn that ends without output is waiting, not lost, until that deadline.
- **The watch cannot stall.** Every MCP fetch carries
  `AbortSignal.timeout(MCP_REQUEST_TIMEOUT_MS)`, and open runs are read concurrently with
  `Promise.allSettled`.
- **An unsent hand-off is sent again** under its own id once a T3 Code
  check passes, as long as it is younger than the deadline. T3 Code's
  `clientRequestId` makes the resend idempotent.
- **Stop steers.** This reverses 0101's "never steered" for the cancel only.
  `code_stop` sends the cancel with `mode: "steer"`, so the orchestrator
  reads it between tool calls. T3 Code answers a steer with the running
  turn's run id and refuses one when no turn runs; then the cancel is queued.
  The hand-off shows `stopping` until that run ends (a `cancel` run in
  `handoff_runs`), then `stopped`.

## Consequences

- tiny-agents now reads GitHub, read-only, through the owner's sandbox. It
  still opens, pushes and merges nothing.
- Without a sandbox, or with `gh` signed out, results still arrive, labelled
  "CI not checked".
- `code_read` and `code_list` are gone; the hand-off card shows the same
  state. The code toolkit is not cataloged, so `code_start` sits next to
  `exec` where the model sees it.
- A later worker writes a `WorkerReport` onto its run, and the same watch
  verifies it.
