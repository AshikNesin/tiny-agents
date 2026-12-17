# ADR 0114: Coding work can run in the sandbox, as one checked conversation

- Status: **accepted** (amends [0101](0101-t3-code-work-goes-to-the-orchestrator-thread.md) and [0113](0113-a-coding-result-is-checked-against-github.md))
- Date: 2026-12-17

## Context

Since d46b2002 every coding request goes to the owner's T3 Code
orchestrator thread, and `code_start` failed when T3 Code was down, not set
up or refused the work. The owner does not want coding to depend on T3 Code
alone, and a small change does not need an orchestrator. The deleted in-app
stack (Code page, diff viewer, harness contract, checkpoints, rewind) is not
coming back.

## Decision

- **A second worker, chosen in code.** `code_start` takes
  `where: "t3" | "sandbox"`, default `t3`. The gate's `plan` calls
  `CodeStore.route` once and memoizes the answer: `sandbox` when asked
  (with `repo` as `owner/name` and a sandbox set up), or when T3 Code's
  check fails with a T3 Code problem and the call names a repository. The
  note "T3 Code was <reason>" is stored on the hand-off
  (`handoffs.worker_note`) and shows on the card and in the reply. With no
  sandbox and no repository the old path stands: the request waits unsent
  until T3 Code answers.
- **One ask.** A sandbox route plans `{ ask: true, personal: true }` with
  `details.asking` ("code in the sandbox on acme/shop: “goal”"), which the
  approval card and Needs you show. Personal means neither yolo nor
  auto-review answers it, so a scheduled routine run is refused.
- **The run is a conversation of the same bot**, started through the core
  `Channel.startUnattended` seam with its own tool list and `allow` list
  (`exec`, `read_file`, `edit_file`, `write_file`): those run without asking
  in that conversation only, and the bot's own permissions do not change.
  The conversation is owned by the hand-off (`ConversationOwner` kind
  `coding`), so it counts as unattended. Its turn ends are heard through the
  plugin's `turn.ended` listener; no plugin imports another.
- **The app does what can be checked.** Preparing the checkout, running the
  repository's check, committing, pushing and opening the pull request are
  app code in `handoffs.sandbox.ts`, with every shell step keyed by the
  hand-off id (`handoffs.sandbox-shell.ts`), so a restart repeats a step
  without doubling it. The model is told not to commit, push or open pull
  requests. The checks in the report are the ones the app ran.
- **State lives in rows.** `sandbox_runs` holds the checkout's phase
  (`preparing → working → finishing → reported`, or `stopped`), branch,
  base, directory and conversation; each round of work is a `handoff_runs`
  row with `worker = 'sandbox'`; each check the app ran is a
  `sandbox_checks` row, so the fix count (`MAX_CHECK_FIXES`) survives a
  restart. Phase moves are compare-and-set.
- **Limits.** A round is aborted after `WORK_LIMIT_MS` (30 minutes) and
  finished with what is there; the run's tool calls stay under the gate's
  `RUN_TOOL_CALL_LIMIT`.
- **The rest is 0113's.** The finish writes a `WorkerReport` onto the round
  (`handoff_runs.report`); `verifyReport` and the watch read GitHub, hold
  pending CI and deliver the reply, unchanged. The worktree is removed with
  `git worktree remove` once the hand-off is final and its pull requests are
  merged or closed.

## Consequences

- tiny-agents pushes branches and opens pull requests again, but only for
  sandbox runs, only as the owner's `gh`, and only after the owner approved
  the run.
- A stop takes effect at once: the conversation is aborted, nothing is
  checked or pushed, and uncommitted work in the worktree is discarded when
  the worktree is tidied.
- Restart recovery for a turn that ended while the server was down rests on
  the wall-clock limit: the finish then runs at most 30 minutes late.
- A request T3 Code accepts at the check but refuses at the send is still
  marked unsent (0113), not moved to the sandbox, because moving it would
  need a second approval.
