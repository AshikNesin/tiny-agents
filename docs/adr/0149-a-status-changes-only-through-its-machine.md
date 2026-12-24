# ADR 0149: A status changes only through its machine

- Status: **accepted**
- Date: 2026-12-24

## Context

Eight tables have a status column with a state machine in
`apps/web/src/shared/machines/`. The machine says which move is legal, but
each write had to remember to ask it. History holds 28 fixes for the race this
leaves: code reads a row, awaits, then writes a status decided from the old
read. The compiler now counts 25 status updates on those tables. Four of them
did not check the current state. One could undo a real change: a schedule that
went wrong again wrote back the status it had read, so a task the owner had
just started became "to do" again.

## Decision

**`transition(db, table, to, where, facts?)` in
`apps/web/src/server/db/transition.ts` is the only way to change a status.** It
is one `UPDATE` whose `WHERE` holds the states the machine lets move to `to`,
so the database compares and writes in one step. It returns whether a row
moved. A caller that lost the race, or asked for an illegal move, gets `false`
and none of its `facts` are written.

**The types refuse every other write.** The app's `db`, and the `tx` it gives a
transaction, do not accept the status column in `update().set()`, and do not
accept `onConflictDoUpdate()` on a table with a machine. The type error is the
fix: "Move this column with transition() from ...". A shorthand, a spread, a
patch held in a variable and a `sql` expression are all refused, because the
type of the value is checked, not its spelling.

**The compiler asks about a new status column.** `STATE_MACHINES` in that file
must have an entry for each table with a column called `status`, `state`,
`phase` or `...Status`: its machine, or `null`. A machine whose states are not
the column's states does not compile.

**Lint R36 refuses raw SQL that updates**, since the types cannot see its
columns: a string or template with `UPDATE ... SET`, `DO UPDATE SET` or
`REPLACE INTO` in the app's server code.

**A fact that must be saved whether or not the state moves is a separate
write**, in the same transaction. A move to the state a row is already in is
not a move.

## What still has no machine

These tables are `null`, and the list should only shrink:

- `providers`: the status is the result of the last check, so any value may
  follow any other.
- `sandbox_runs`: `movePhase()` takes its start states from the caller. The
  phases need a machine of their own.
- `jobs` and `notification_log`: `packages/jobs` and `packages/core` write
  them, and those packages do not use the app's `db`.

## What is not covered

- The state a row is inserted with. The machine's `initial` list is not
  checked on `insert()`.
- A `null` added to `STATE_MACHINES`, a cast (`db as ...`, `any`), or a table
  held in a variable typed only as `SQLiteTable`. Review sees these.
- An `onConflictDoUpdate()` called after `onConflictDoNothing()` in one
  statement.
- A second status column in a table that already has an entry, such as
  `toldStatus`, and a state column with a name outside the four patterns.
- Raw SQL put together from pieces, so that no one string holds the statement.
- A plugin the owner or a bot writes at run time, which nothing type-checks.

## Alternatives that lost

- **A lint rule on `.set({ status })`.** It matches a spelling. A spread or a
  variable passes it, and 3 of the 25 writes were written that way.
- **A `transition` on each machine.** Machines are in `shared/`, which the page
  also loads, and cannot import the database.
- **A trigger in SQLite.** It would cover raw SQL too, but it copies every
  machine into a migration, and each change to a machine would need another.
