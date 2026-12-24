#!/usr/bin/env node
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import process from "node:process";

const DIR = "docs/adr";
const README = `${DIR}/README.md`;
const COMMAND = "pnpm gen:adr-index";
const INDEX_HEADING = "\n## Index\n";
const HEADING = /^# (?:ADR )?(\d{4})(?::| —) (.+)\n/;
const STATUS = /^Status: \**(accepted|proposed|superseded|reverted)\b/;
const NUMBERED_BY_GROOT = [
  "0004-hono-drizzle-sqlite-workers.md",
  "0005-base-ui-replaces-radix.md",
  "0006-one-ai-provider-layer.md",
  "0007-one-contract-per-api-slice.md",
  "0008-one-declaration-per-feature.md",
];

const names = readdirSync(DIR)
  .filter((name) => name.endsWith(".md") && name !== "README.md")
  .sort();
const problems = [];

const rows = names.map((name) => {
  const number = name.slice(0, 4);
  const text = readFileSync(`${DIR}/${name}`, "utf8");
  const [, headingNumber, title = ""] = HEADING.exec(text) ?? [];
  if (headingNumber !== number) {
    problems.push(
      `${DIR}/${name}: name the file NNNN-short-slug.md and start it with "# ADR NNNN: Title", with one number in both.`,
    );
  }
  const status = text
    .split("\n## ")[0]
    .split("\n- ")
    .find((item) => item.startsWith("Status: "));
  const [, state = ""] = STATUS.exec(status ?? "") ?? [];
  if (!state) {
    problems.push(
      `${DIR}/${name}: add a line under the title that starts "- Status: " and then accepted, proposed, superseded or reverted.`,
    );
  }
  const later = new Set(
    (status?.match(/\b0\d{3}\b/g) ?? []).filter((cited) => cited > number).sort(),
  );
  return [
    number,
    `[${title.replaceAll("|", "\\|")}](${name})`,
    later.size > 0 ? `${state} (see ${[...later].join(", ")})` : state,
  ];
});

const nextFree = String(Math.max(0, ...rows.map(([number]) => Number(number))) + 1).padStart(
  4,
  "0",
);
const ownerOf = new Map();
for (const name of names.filter((file) => !NUMBERED_BY_GROOT.includes(file))) {
  const number = name.slice(0, 4);
  const owner = ownerOf.get(number);
  if (owner) {
    problems.push(
      `${DIR}/${owner} and ${DIR}/${name} share the number ${number}. Give the one your branch adds ${nextFree}, the next free number, in its file name, its heading and every link to it, then run \`${COMMAND}\`.`,
    );
  } else ownerOf.set(number, name);
}

function table(cells) {
  const widths = cells[0].map((_, column) => Math.max(...cells.map((row) => row[column].length)));
  const line = (row, fill) =>
    `| ${row.map((cell, column) => cell.padEnd(widths[column], fill)).join(" | ")} |`;
  const [header, ...body] = cells.map((row) => line(row, " "));
  return [header, line(["", "", ""], "-"), ...body].join("\n");
}

const committed = readFileSync(README, "utf8");
const at = committed.indexOf(INDEX_HEADING);
if (at === -1) problems.push(`${README}: put back the "## Index" heading the table goes under.`);
const generated = `${committed.slice(0, at)}${INDEX_HEADING}
${table([["#", "Title", "Status"], ...rows])}
`;

if (problems.length === 0) {
  if (process.argv.includes("--write")) writeFileSync(README, generated);
  else if (committed !== generated) {
    problems.push(
      `${README}: the index differs from the ADR files. Run \`${COMMAND}\` and commit the result.`,
    );
  }
}

for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exit(1);
console.log(`ADR index: ${rows.length} records, next free number ${nextFree}`);
