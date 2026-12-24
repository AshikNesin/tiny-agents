# tiny-agents agent index

Use **pnpm**, never npm, yarn or a bare `vp`. Run `pnpm install` in each new
worktree, or its git hooks never run.

## Checks carry the rules

`pnpm verify:static` runs every gate CI runs (`scripts/gates.mjs`). Lint rules
live in `scripts/lint/boundaries.ts`. Each failure message names its fix: do
what it says, and never silence, skip or loosen a check to get green.

`pnpm test` runs server tests and `pnpm test:client` client tests; add a file
or flag after `--` to narrow them (`pnpm test -- --changed`). Run
`pnpm test:all` once before you finish.

A PR merges only when its `All checks` is green at its head. Told to merge, arm
auto-merge (squash) and leave it; if GitHub refuses, wait for green.

## Judgment no check catches

- A new test fails before the change and passes after it. Call the real
  function, route or component and assert what a caller observes: the return
  value, the saved row, the HTTP status and body, or the text on screen.
- Mock only a boundary this process does not own (network, clock, third-party
  SDK, subprocess). The database is the real in-memory SQLite. Where code
  already takes a port, pass a fake for it. Never mock the code you changed and
  assert the mock was called.
- An expected value is a literal or a worked example, never recomputed the way
  the code computes it.
- A doc or changeset names the code that owns a list or number, never a copy.
- An input that turns a safety check on is required, never optional.
- Read the ADR in `docs/adr/` before reversing a decision it records.
- When the operator corrects you, fix it and add the lint, type or test that
  would have caught it, with a row in `docs/reference/rules.md`. Prose here is
  the last resort.
- If you find a bug unrelated to the changes you're making, mention it briefly and open a new issue to track it. Don't stop to fix it.
