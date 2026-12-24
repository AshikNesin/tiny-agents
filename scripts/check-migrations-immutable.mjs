import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";
import { mergeBase } from "./lib/merge-base.mjs";
import { workingTreeCommit } from "./lib/working-tree.mjs";

const MIGRATIONS_DIR = "apps/web/drizzle";
const JOURNAL = `${MIGRATIONS_DIR}/meta/_journal.json`;
const GENERATED_INDEX = `${MIGRATIONS_DIR}/index.ts`;

const { values } = parseArgs({
  options: { base: { type: "string", default: "origin/main" }, root: { type: "string" } },
});
const root = values.root ?? process.cwd();
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

const base = mergeBase(values.base, root);
const head = workingTreeCommit(root);
const changed = git("diff", "--name-status", "--no-renames", base, head, "--", MIGRATIONS_DIR)
  .split("\n")
  .filter(Boolean)
  .map((line) => line.split("\t"))
  .filter(([status, file]) => status !== "A" && file !== GENERATED_INDEX);

const entries = (json) => JSON.parse(json).entries.map((entry) => JSON.stringify(entry));

function journalOnlyAppends() {
  const before = entries(git("show", `${base}:${JOURNAL}`));
  const after = entries(readFileSync(path.join(root, JOURNAL), "utf8"));
  return before.every((entry, i) => entry === after[i]);
}

const problems = changed.filter(([status, file]) => {
  if (file === JOURNAL && status === "M") return !journalOnlyAppends();
  return true;
});

if (problems.length === 0) {
  console.log(`migrations: no applied migration changed since ${base.slice(0, 7)}`);
  process.exit(0);
}
const restore = (status, file) =>
  file === JOURNAL && status === "M"
    ? "Restore the edited entries and keep the appended ones"
    : `Restore it with \`git checkout ${base.slice(0, 7)} -- ${file}\``;
for (const [status, file] of problems) {
  console.error(
    `${file} ${status === "D" ? "deleted" : "edited"} after it was applied. ${restore(status, file)}, and add a new migration with \`pnpm db:generate\` instead.`,
  );
}
process.exit(1);
