import { readdirSync, readFileSync } from "node:fs";
const dir = process.argv[2] + "/docs/adr/";
const strip = (s) =>
  s
    .replace(/\*\*|_|`/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
const index = new Map();
for (const l of readFileSync(dir + "README.md", "utf8").split("\n")) {
  const m = /^\|\s*(\d{4})\s*\|\s*\[(.+?)\]\((.+?)\)\s*\|\s*(.*?)\s*\|$/.exec(l);
  if (m) index.set(m[3], { title: strip(m[2]), status: strip(m[4]) });
}
let files = 0,
  both = 0,
  titleOnly = 0,
  missing = 0;
const diffs = [];
for (const f of readdirSync(dir).filter((f) => /^\d{4}-/.test(f))) {
  files++;
  const t = readFileSync(dir + f, "utf8");
  const title = strip((/^#\s*(?:ADR[- ]?\d+\s*[:.\u2014-]\s*)?(.+)$/m.exec(t) ?? [])[1] ?? "");
  const status = strip((/^[-*]?\s*\**Status:?\**:?\s*(.+)$/im.exec(t) ?? [])[1] ?? "");
  const row = index.get(f);
  if (!row) {
    missing++;
    diffs.push(`not in index: ${f}`);
    continue;
  }
  const tOk = row.title === title,
    sOk = row.status === status;
  if (tOk && sOk) both++;
  else {
    if (tOk) titleOnly++;
    if (diffs.length < 8)
      diffs.push(`${f}\n   index: ${row.title} | ${row.status}\n   file:  ${title} | ${status}`);
  }
}
console.log({
  files,
  indexRows: index.size,
  identical: both,
  titleMatchesStatusDiffers: titleOnly,
  notInIndex: missing,
});
console.log(diffs.join("\n"));
