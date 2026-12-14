# ADR 0087: A thread may work in the project's checkout instead of a worktree

- Status: **reverted** by the move to T3 Code only ([Code](../features/code.md)); before that accepted (amends [0021](0021-code-projects-and-worktrees.md) and [0039](0039-code-threads-and-runs.md))
- Date: 2026-12-13

## Context

ADR 0021 gave every project thread its own worktree on a new branch, and
0039 made that the only way to start one. That isolates parallel threads,
but each worktree starts empty: dependencies are installed again, a dev
server or a half-done change in the project's checkout is out of reach,
and a quick task waits for `setup` first. The owner asked to be able to
work in the checkout as it is.

## Decision

- **Starting a thread picks where it works.** `ThreadCreateBody.workspace`
  is `worktree` (the default, ADR 0021) or `checkout`. The new-thread
  composer shows the choice and remembers the last one.
- **In the checkout, the thread keeps the checkout's branch.** When the
  checkout is on the base branch, or on no branch, the app cuts a new
  `<prefix>/<slug>` branch in place from its current HEAD
  (`Workspace.branchInPlace`), so publishing still opens a pull request.
  Uncommitted work in the checkout stays. `branch` cannot be combined with
  `checkout`.
- **One live thread holds the checkout at a time.** A second start answers
  409 and points at a worktree. An archived thread does not hold it.
- **The checkout is never removed.** `onCheckout` in `code.projects.ts`
  says whether a thread's worktree is the checkout; archive, unarchive,
  delete, a failed start and project delete skip removal and the archive
  and setup scripts for it. The Thread-Id commit trailer is not installed,
  so the owner's own later commits there are not tagged.
- **Remote workers cannot use it.** They work on their own machine (ADR
  0084); asking for `checkout` with one answers 400, and the composer hides
  the choice for them.

## Consequences

- No schema change: a checkout thread is a `code_threads` row whose
  `worktree` is the project's `checkout_path`.
- Review, checkpoints, publish and the terminal read `worktree`, so they
  work unchanged. Rewind restores files in the checkout itself.
- The project's checkout can now sit on a thread's branch; new worktrees
  still branch from the freshly fetched `origin/<base>`, so they are not
  affected.
