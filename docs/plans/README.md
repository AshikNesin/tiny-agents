# Plans

A plan is the step list for one piece of work that spans sessions or is handed
to someone else, usually an agent in a fresh worktree. Each plan is
`docs/plans/NNN-slug.md`, copied from [TEMPLATE.md](TEMPLATE.md). The design
behind this folder is issue #766.

## When to write which

- **Issue**: the design and the why. The plan links to it.
- **Plan**: the steps that carry a design out. A change done in one session
  needs none.
- **ADR** (`docs/adr/`): a decision that must stay true after the work is done.
- **Changeset**: what changed for users, added with the code.

## How a plan is run

1. Run the drift check. If the code the plan touches has moved, compare it
   with what the steps assume.
2. Do the steps in order. A step is done when its **Verify** command gives the
   expected result written in the plan.
3. When a STOP condition happens, stop and ask. Set the state to
   `BLOCKED: <reason>`.
4. When the done criteria hold, set the state to `DONE` in the same change as
   the code.

## State

The state lives only in this table. Allowed states: `TODO`, `IN PROGRESS`,
`DONE`, `BLOCKED: <reason>`, `REJECTED: <reason>`. The `Plans` gate
(`scripts/check-plans.ts`) fails when a plan has no row, a row has no plan, two
plans share a number, a state is not one of these, or a step has no Verify
line.

| Plan | Title | State |
| ---- | ----- | ----- |
