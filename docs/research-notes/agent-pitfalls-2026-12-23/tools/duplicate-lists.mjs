import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const root = path.resolve(process.argv[2]);
const files = execSync("git ls-files apps packages mobile/android scripts", { cwd: root })
  .toString()
  .trim()
  .split("\n")
  .filter(
    (f) =>
      /\.(ts|tsx|mjs|kt)$/.test(f) &&
      !/vendor\/|\.test\.|src\/test\/|scripts\/demo|\.gen\.ts|testing/.test(f) &&
      existsSync(path.join(root, f)),
  );
const lists = [];
for (const f of files) {
  const s = readFileSync(path.join(root, f), "utf8");
  const add = (body, at, kind) => {
    const m = [...new Set([...body.matchAll(/"([\w.:/-]{2,40})"/g)].map((x) => x[1]))].sort();
    if (m.length >= 3 && m.length <= 60)
      lists.push({ f, line: s.slice(0, at).split("\n").length, kind, m });
  };
  if (f.endsWith(".kt")) {
    for (const m of s.matchAll(/\b(?:setOf|listOf|mapOf)\(([^()]*(?:"[^"]*"[^()]*){3,})\)/g))
      add(m[1], m.index, "kt set");
    for (const m of s.matchAll(/when\s*\([^)]*\)\s*\{([\s\S]*?)\n\s*\}/g))
      add(
        [...m[1].matchAll(/^\s*((?:"[\w.:-]+",?\s*)+)->/gm)].map((x) => x[1]).join(" "),
        m.index,
        "kt when",
      );
    for (const m of s.matchAll(/enum class \w+[^{]*\{([\s\S]*?)\n\s*\}/g))
      add(m[1], m.index, "kt enum");
    continue;
  }
  for (const m of s.matchAll(/(?:\|\s*)?"[\w.:/-]+"(?:\s*\|\s*"[\w.:/-]+"){2,}/g))
    add(m[0], m.index, "union");
  for (const m of s.matchAll(/\[\s*("[\w.:/-]+"\s*,?\s*){3,}\]/g)) add(m[0], m.index, "array");
}
const j = (a, b) => {
  const B = new Set(b);
  const i = a.filter((x) => B.has(x)).length;
  return i / (a.length + b.length - i);
};
const seen = new Set();
const groups = [];
for (let i = 0; i < lists.length; i++) {
  if (seen.has(i)) continue;
  const g = [lists[i]];
  for (let k = i + 1; k < lists.length; k++)
    if (!seen.has(k) && j(lists[i].m, lists[k].m) >= 0.75) {
      g.push(lists[k]);
      seen.add(k);
    }
  if (new Set(g.map((x) => x.f)).size > 1) groups.push(g);
}
console.log(`${lists.length} lists of 3+ strings; ${groups.length} groups repeated across files`);
for (const g of groups.sort((a, b) => b.length * b[0].m.length - a.length * a[0].m.length)) {
  const same = g.every((x) => x.m.join() === g[0].m.join());
  console.log(
    `\n[${same ? "same" : "DIFFERS"}] ${g[0].m.slice(0, 12).join(", ")}${g[0].m.length > 12 ? ` … (${g[0].m.length})` : ""}`,
  );
  for (const x of g)
    console.log(
      `   ${x.kind}\t${x.f}:${x.line}${
        same
          ? ""
          : "\t" +
            x.m
              .filter((y) => !g[0].m.includes(y))
              .map((y) => "+" + y)
              .concat(g[0].m.filter((y) => !x.m.includes(y)).map((y) => "-" + y))
              .join(" ")
      }`,
    );
}
