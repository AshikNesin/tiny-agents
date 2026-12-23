import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const root = path.resolve(process.argv[2]);
const files = execSync("git ls-files", { cwd: root, maxBuffer: 1e9 }).toString().trim().split("\n");
const adrs = files.filter((f) => /^docs\/adr\/\d/.test(f));
const read = (f) => readFileSync(path.join(root, f), "utf8");
const src = files.filter(
  (f) =>
    /^(apps|packages|mobile\/android)\/.*\.(ts|tsx|kt)$/.test(f) &&
    !/\.test\.|src\/test\/|vendor/.test(f),
);
let live = 0,
  stale = 0,
  staleAdrs = new Set();
const named = new Map();
for (const a of adrs)
  for (const m of new Set(
    [
      ...read(a).matchAll(
        /`((?:apps|packages|scripts|tests|mobile)\/[\w./-]+\.(?:ts|tsx|mjs|kt|json))`/g,
      ),
    ].map((x) => x[1]),
  )) {
    if (existsSync(path.join(root, m))) {
      live++;
      (named.get(m) ?? named.set(m, []).get(m)).push(a);
    } else {
      stale++;
      staleAdrs.add(a);
    }
  }
console.log(
  `${adrs.length} ADRs name ${live + stale} file paths; ${stale} (${Math.round((100 * stale) / (live + stale))}%) no longer exist, in ${staleAdrs.size} ADRs`,
);
console.log(
  `${src.length} source files; ${src.filter((f) => named.has(f)).length} are named by at least one ADR`,
);
console.log(
  `source files that name an ADR: ${src.filter((f) => /ADR \d{4}|docs\/adr/.test(read(f))).length}`,
);
const sup = adrs.filter((a) => /superseded|amended by/i.test(read(a).slice(0, 1200)));
console.log(`ADRs whose header says superseded or amended: ${sup.length}`);
console.log("most named files:");
for (const [f, l] of [...named].sort((a, b) => b[1].length - a[1].length).slice(0, 12))
  console.log(`${l.length}\t${f}`);
const dup = {};
for (const a of adrs) {
  const n = path.basename(a).slice(0, 4);
  (dup[n] ??= []).push(a);
}
console.log(
  "ADR numbers used twice:",
  Object.entries(dup)
    .filter(([, l]) => l.length > 1)
    .map(([n, l]) => `${n}(${l.length})`)
    .join(", "),
);
