import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
const walk = (d, o = []) => {
  for (const f of readdirSync(d)) {
    if (f === "node_modules" || f === "dist") continue;
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) walk(p, o);
    else if (f.endsWith(".ts")) o.push(p);
  }
  return o;
};
let guarded = 0,
  unguarded = 0;
const list = [];
for (const root of process.argv.slice(2))
  for (const f of walk(root)) {
    const t = readFileSync(f, "utf8");
    for (const m of t.matchAll(/\.update\((\w+)\)\s*\.set\(/g)) {
      const stmt = t.slice(m.index, m.index + 900).split(/;\n/)[0];
      const setBody = stmt.slice(
        0,
        stmt.indexOf(".where(") === -1 ? stmt.length : stmt.indexOf(".where("),
      );
      if (!/\b(status|state|\w+Status)\s*[:,}]/.test(setBody)) continue;
      const where = stmt.slice(setBody.length);
      const ok = /sourcesOf\(|\.(status|state|\w+Status)\b/.test(where);
      if (ok) guarded++;
      else {
        unguarded++;
        list.push(`${f}:${t.slice(0, m.index).split("\n").length} ${m[1]}`);
      }
    }
  }
console.log({ statusWrites: guarded + unguarded, guardedByStartState: guarded, unguarded });
console.log(list.join("\n"));
