# ADR 0063: Code drivers share one thread book

- Status: **reverted** by the move to T3 Code only ([Code](../features/code.md)); before that accepted (amends [0011](0011-code-harness-adapters.md))
- Date: 2026-12-06

## Context

ADR 0011 keeps every Code thread as a row in the host's `ThreadIndex`, and
ADR 0057 left two drivers, Native (`pi`) and Claude Code. Each driver wrote
the same thread bookkeeping by hand, almost line for line: a cache of
per-thread records loaded from the index, a chain that runs one thread's
work in order, a chain that writes its row in order, list, create (with the
row taken back when the first send fails), archive, rename, and the
subscribe and error handling around `watchThread`. A fix to one copy, such
as logging a failed row write, did not reach the other.

## Decision

`packages/code/src/server/book.ts` holds that bookkeeping once, as
`ThreadBook`. A driver builds one with its instance id, two words for its
messages (`label`, which starts its log lines, and `name`, which names its
threads in a not-found error), and `open(row)`, which returns the engine's own part of a record
(or nothing for a row it does not run). The book adds the shared part
(`nativeId`, `row`, `feed`, the two chains) and owns the instance's event
emitter.

The driver keeps everything its engine does: loading history, sending,
stopping, answering, snapshots, forks and the turn-end logic. Where the two
drivers differ it passes a step to the book rather than the book choosing:
what `watchThread` does after subscribing, what happens after an archive
(Claude Code closes the process), and how a renamed thread is summarized.

## Consequences

- Each driver is about 100 to 115 lines shorter, and the shared behaviour
  is tested once against the in-memory index
  (`tests/server/code/thread-book.test.ts`).
- Both drivers now log a failed row write (Claude Code used to swallow it)
  and Claude Code stops tracking a thread whose first send failed.
- The `HarnessInstance` contract is unchanged; the book is internal to
  `packages/code`.

## Alternatives considered

- **A base class drivers extend.** Rejected: the drivers are closures over
  their engine, and a class hierarchy would make every engine step an
  override. A helper object they call keeps the engine code where it is.
- **Also share fork and the watch's first snapshot.** Rejected: fork takes a
  different title, effort and data per engine, and the two watches treat a
  failed history read differently (Native stops, Claude Code still sends
  what it has). Forcing them together would change behaviour for no gain.
