import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import path from "node:path";
const root = process.argv[2];
const names = new Map();
const pkgs = [];
for (const base of ["packages", "apps"])
  for (const d of readdirSync(path.join(root, base))) {
    const pj = path.join(root, base, d, "package.json");
    if (!existsSync(pj)) continue;
    const j = JSON.parse(readFileSync(pj, "utf8"));
    pkgs.push({
      dir: path.join(root, base, d),
      name: j.name,
      deps: new Set(
        Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies }),
      ),
    });
    names.set(j.name, d);
  }
const walk = (d, out = []) => {
  for (const f of readdirSync(d)) {
    if (f === "node_modules" || f === "dist") continue;
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts)$/.test(f)) out.push(p);
  }
  return out;
};
let total = 0,
  bad = 0;
const rows = [];
for (const p of pkgs) {
  const undeclared = new Map();
  for (const f of walk(p.dir))
    for (const m of readFileSync(f, "utf8").matchAll(/from\s+["'](@[\w-]+\/[\w.-]+)[^"']*["']/g)) {
      if (!names.has(m[1]) || m[1] === p.name) continue;
      total++;
      if (!p.deps.has(m[1])) {
        bad++;
        undeclared.set(m[1], (undeclared.get(m[1]) ?? 0) + 1);
      }
    }
  rows.push(
    `${p.name}\tdeclares ${[...p.deps].filter((d) => names.has(d)).length} workspace deps\tundeclared: ${[...undeclared].map(([k, v]) => `${k} x${v}`).join(", ") || "none"}`,
  );
}
console.log(rows.join("\n"));
console.log(`workspace imports ${total}, undeclared ${bad}`);
