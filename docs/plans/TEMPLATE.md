# Plan NNN: <what is true when this is done>

Run the drift check first. Do the steps in order, and start a step only once
the previous step's Verify gives its expected result. On a STOP condition, stop,
ask, and set this plan's state in `docs/plans/README.md` to
`BLOCKED: <reason>`.

## Status

- **Priority**: P1 | P2 | P3
- **Effort**: S | M | L
- **Risk**: LOW | MEDIUM | HIGH
- **Planned at**: commit `<sha>`, <date>
- **Design**: #<issue>

## Drift check

```bash
git diff --stat <sha>..HEAD -- <paths the steps touch>
```

No output: the code has not moved since the plan was written. Any output:
compare those files with what the steps assume. On a mismatch, STOP.

## STOP conditions

- The drift check shows a change the steps did not expect.
- A Verify command gives a result other than the one written.
- <a case where this plan's assumptions are wrong>

## Steps

### Step 1: <what this step does>

<the change, naming the files>

**Verify**: `<command>` → <expected result>

### Step 2: <what this step does>

<the change>

**Verify**: `pnpm test -- <test file>` → the new test passes.

## Done criteria

- `pnpm verify:static` and `pnpm test:all` pass.
- <what a reviewer checks>
- This plan's state in `docs/plans/README.md` is `DONE`.
