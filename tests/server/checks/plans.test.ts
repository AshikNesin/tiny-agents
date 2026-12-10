import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { indexProblems, planProblems } from "../../../scripts/check-plans";

const template = readFileSync("docs/plans/TEMPLATE.md", "utf8");
const readme = readFileSync("docs/plans/README.md", "utf8");

const plan = `# Plan 001: Backups download

## Status

- **Priority**: P2
- **Planned at**: commit \`353ef5c\`, 2026-12-10

## Drift check

    git diff --stat 353ef5c..HEAD -- apps/web/src/server/api/backup

## STOP conditions

- The backup route has moved.

## Steps

### Step 1: Add the route

**Verify**: \`pnpm test -- tests/server/api/backup.test.ts\` → 1 passed.

### Step 2: Add the button

Wire it into Settings.

## Done criteria

- A download starts from Settings.
`;

const index = (rows: string) =>
  `# Plans\n\n## State\n\n| Plan | Title | State |\n| ---- | ----- | ----- |\n${rows}`;

describe("plans gate", () => {
  it("passes the template and the real state table", () => {
    expect(planProblems("TEMPLATE.md", template)).toEqual([]);
    expect(indexProblems(readme, [])).toEqual([]);
  });

  it("fails a step with no Verify line, naming the step", () => {
    expect(planProblems("001-backups.md", plan)).toEqual([
      'docs/plans/001-backups.md "### Step 2: Add the button" has no "**Verify**: <command> → <expected result>" line. Add one, or merge the step into the next.',
    ]);
  });

  it("fails a plan missing its STOP conditions and planned-at commit", () => {
    const bare = plan
      .replace("## STOP conditions\n\n- The backup route has moved.\n", "")
      .replace("- **Planned at**: commit `353ef5c`, 2026-12-10\n", "");
    expect(planProblems("001-backups.md", bare)).toEqual([
      'docs/plans/001-backups.md has no "## STOP conditions" section. Copy it from docs/plans/TEMPLATE.md.',
      'docs/plans/001-backups.md has no "- **Planned at**: commit `<sha>`" line under "## Status". Add the commit the plan was written at.',
      'docs/plans/001-backups.md "### Step 2: Add the button" has no "**Verify**: <command> → <expected result>" line. Add one, or merge the step into the next.',
    ]);
  });

  it("passes plans that each have one row with an allowed state", () => {
    const rows =
      "| [001](001-backups.md) | Backups | IN PROGRESS |\n| [002](002-jobs.md) | Jobs | BLOCKED: waiting on #700 |\n";
    expect(indexProblems(index(rows), ["001-backups.md", "002-jobs.md"])).toEqual([]);
  });

  it("fails a plan with no row, a row with no plan, an unknown state and a shared number", () => {
    const rows =
      "| [001](001-backups.md) | Backups | WIP |\n| [003](003-gone.md) | Gone | DONE |\n";
    expect(indexProblems(index(rows), ["001-backups.md", "001-jobs.md"])).toEqual([
      'docs/plans/README.md row for 001-backups.md has state "WIP". Use TODO, IN PROGRESS, DONE, "BLOCKED: <reason>" or "REJECTED: <reason>".',
      "docs/plans/README.md has a row for 003-gone.md, which is not in docs/plans. Fix the link, or delete the row.",
      "docs/plans/001-jobs.md has no row in the docs/plans/README.md state table. Add one with its state.",
      "Plans 001-backups.md and 001-jobs.md share number 001. Renumber one to the next free number.",
    ]);
  });

  it("fails a blocked or rejected state with no reason", () => {
    const rows = "| [001](001-backups.md) | Backups | REJECTED: |\n";
    expect(indexProblems(index(rows), ["001-backups.md"])).toEqual([
      'docs/plans/README.md row for 001-backups.md has state "REJECTED:". Use TODO, IN PROGRESS, DONE, "BLOCKED: <reason>" or "REJECTED: <reason>".',
    ]);
  });
});
