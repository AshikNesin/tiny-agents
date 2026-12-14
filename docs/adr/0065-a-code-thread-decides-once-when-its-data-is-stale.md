# 0065: A Code thread decides once when its data is stale

- Status: **reverted** by the move to T3 Code only ([Code](../features/code.md)); before that accepted
- Date: 2026-12-06

## Context

A Code thread's panes (Changes, Files, Pull request, next steps) and the pull
request review page each read server data that goes stale when the agent works
or the files on disk change. Each page built its own `refreshKey` string from
the thread's list row (`working`, `cursor`, `pr.loop`), the live changes
stream's version, or the review's head commit, and passed it down as a prop.
The panes then reacted differently: the Changes pane waited 750 ms for the key
to settle, the Files pane put the raw key into its query key and so re-read on
every disk write, and the pull request view re-read on every key change. The
same templates were copied between call sites, and query keys such as
`["code", "thread", id]` were written inline in several files.

## Decision

- `useThreadFreshness` in `apps/web/src/client/lib/code/use-thread-freshness.ts`
  is the one place that decides a thread's data is stale. It watches the
  thread's list row and, while the workspace's Changes or Files pane is open,
  the thread's changes stream, and invalidates that thread's queries: the pull request view at once when a
  turn moves, the changed files, checkpoints and file list once the changes
  settle (`useSteadyKey`, 750 ms).
- Panes take no `refreshKey`. They query by a stable key from `codeKeys` in
  `apps/web/src/client/lib/code/keys.ts` and are refetched by invalidation.
  A pane still re-reads at once after a write it makes itself (save, revert,
  mark viewed).
- A page mounts the hook once: the workspace for the open thread, the pull
  request review for its assistant thread, with the review's checkout as the
  `worktree` and its head commit as an extra `version`. The review page does
  not watch the changes stream: its files follow the assistant's turns and the
  head commit, as they did before.

## Consequences

- The Files pane's file list and changed files now re-read once the changes
  settle, not on every disk write, and stay on screen while they re-read
  instead of starting a new cache entry per key. An open file and a search
  are not in the lists, so they keep what they read, as before.
- The branch line in the Changes pane follows turns (as next steps did), not
  settled disk changes; a commit by the agent moves the thread's cursor, so it
  still updates.
- A new pane that shows thread data adds its key to `codeKeys` and, if it goes
  stale with the thread, to the lists in `use-thread-freshness.ts`; it does not
  take a key prop.
