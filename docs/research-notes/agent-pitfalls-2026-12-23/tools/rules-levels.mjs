import { readFileSync } from "node:fs";
import path from "node:path";
const t = readFileSync(path.join(process.argv[2], "docs/reference/rules.md"), "utf8");
const rows = t
  .split("\n")
  .filter((l) => l.startsWith("|") && !/^\| (Rule|-)/.test(l))
  .map((l) =>
    l
      .split("|")
      .slice(1, 3)
      .map((x) => x.trim()),
  );
const lvl = ([_rule, e]) =>
  /typecheck|Kotlin compiler/.test(e)
    ? "types"
    : /\bR\d+/.test(e)
      ? "lint"
      : /pnpm (check|lint)|scripts\/(check|prod|gates|ci|lib)|Migrations gate|layout|gates\.mjs/.test(
            e,
          )
        ? "CI check"
        : /tests\/|Test\.kt/.test(e)
          ? "test"
          : /Judgment/.test(e)
            ? "prose"
            : "other";
const by = {};
for (const r of rows) (by[lvl(r)] ??= []).push(r);
console.log("rows", rows.length);
for (const [k, v] of Object.entries(by)) console.log(k, v.length);
console.log("\nprose:");
for (const r of by.prose ?? []) console.log("-", r[0]);
console.log("\nother:");
for (const r of by.other ?? []) console.log("-", r.join(" => "));
