#!/usr/bin/env tsx
import { readFileSync, readdirSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

const DIR = "docs/plans";
const INDEX = `${DIR}/README.md`;
const TABLE = "## State";
const PLAN_FILE = /^(\d{3})-[a-z0-9-]+\.md$/;
const STATE = /^(TODO|IN PROGRESS|DONE|(BLOCKED|REJECTED): \S.*)$/;
const SECTIONS = [
  "## Status",
  "## Drift check",
  "## STOP conditions",
  "## Steps",
  "## Done criteria",
];

function section(text: string, heading: string): string | null {
  const lines = text.split("\n");
  const start = lines.indexOf(heading);
  if (start === -1) return null;
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

export function planProblems(file: string, text: string): string[] {
  const at = `${DIR}/${file}`;
  const problems = SECTIONS.filter((heading) => section(text, heading) === null).map(
    (heading) => `${at} has no "${heading}" section. Copy it from ${DIR}/TEMPLATE.md.`,
  );
  if (!/\*\*Planned at\*\*: commit `[^`]+`/.test(section(text, "## Status") ?? "")) {
    problems.push(
      `${at} has no "- **Planned at**: commit \`<sha>\`" line under "## Status". Add the commit the plan was written at.`,
    );
  }
  if (!(section(text, "## Drift check") ?? "").includes("git diff")) {
    problems.push(
      `${at} has no \`git diff\` command under "## Drift check". Add \`git diff --stat <sha>..HEAD -- <paths the steps touch>\`.`,
    );
  }
  const steps = (section(text, "## Steps") ?? "")
    .split(/^(?=### )/m)
    .filter((s) => s.startsWith("### "));
  if (steps.length === 0) {
    problems.push(`${at} has no "### Step" under "## Steps". Add at least one step.`);
  }
  for (const step of steps) {
    if (!/^\*\*Verify\*\*: \S/m.test(step)) {
      problems.push(
        `${at} "${step.split("\n")[0]}" has no "**Verify**: <command> → <expected result>" line. Add one, or merge the step into the next.`,
      );
    }
  }
  return problems;
}

export function indexProblems(index: string, files: readonly string[]): string[] {
  const table = section(index, TABLE);
  if (table === null) return [`${INDEX} has no "${TABLE}" section. Add the state table.`];
  const problems: string[] = [];
  const rows = new Map<string, string>();
  for (const line of table.split("\n")) {
    const file = line.match(/^\|[^|]*\]\(([^)]+)\)/)?.[1];
    if (!file) continue;
    const state = line.split("|").at(-2)?.trim() ?? "";
    rows.set(file, state);
    if (!files.includes(file)) {
      problems.push(
        `${INDEX} has a row for ${file}, which is not in ${DIR}. Fix the link, or delete the row.`,
      );
    }
    if (!STATE.test(state)) {
      problems.push(
        `${INDEX} row for ${file} has state "${state}". Use TODO, IN PROGRESS, DONE, "BLOCKED: <reason>" or "REJECTED: <reason>".`,
      );
    }
  }
  const byNumber = new Map<string, string[]>();
  for (const file of files) {
    if (!rows.has(file)) {
      problems.push(
        `${DIR}/${file} has no row in the ${INDEX} state table. Add one with its state.`,
      );
    }
    const number = file.slice(0, 3);
    byNumber.set(number, [...(byNumber.get(number) ?? []), file]);
  }
  for (const [number, same] of byNumber) {
    if (same.length > 1) {
      problems.push(
        `Plans ${same.join(" and ")} share number ${number}. Renumber one to the next free number.`,
      );
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const plans = readdirSync(DIR).filter((file) => PLAN_FILE.test(file));
  const read = (file: string) => readFileSync(`${DIR}/${file}`, "utf8");
  const problems = [
    ...indexProblems(read("README.md"), plans),
    ...["TEMPLATE.md", ...plans].flatMap((file) => planProblems(file, read(file))),
  ];
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) process.exit(1);
  console.log(
    `plans: ${plans.length} plans in ${DIR}, each with a state row and a Verify line per step`,
  );
}
