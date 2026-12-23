import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const root = path.resolve(process.argv[2]);
const files = execSync("git ls-files apps/web/src", { cwd: root })
  .toString()
  .trim()
  .split("\n")
  .filter((f) => /\.tsx?$/.test(f) && existsSync(path.join(root, f)));
const set = new Set(files);
const read = (f) => readFileSync(path.join(root, f), "utf8");
const hit = (b) =>
  [b, b + ".ts", b + ".tsx", b + "/index.ts", b + "/index.tsx"]
    .map((x) => path.posix.normalize(x))
    .find((x) => set.has(x));
const imp =
  /(?:^|\n)\s*(import|export)\s+(type\s+)?([^;'"]*?)\s*from\s+["']([^"']+)["']|(?:^|\n)import\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']/g;
const edges = [];
for (const f of files)
  for (const m of read(f).matchAll(imp)) {
    const s = m[4] ?? m[5] ?? m[6];
    const r = s.startsWith("@/")
      ? hit("apps/web/src/client/" + s.slice(2))
      : s.startsWith(".")
        ? hit(path.posix.join(path.posix.dirname(f), s))
        : undefined;
    const names =
      m[3]
        ?.match(/\{([\s\S]*)\}/)?.[1]
        ?.split(",")
        .map((x) => x.trim())
        .filter(Boolean) ?? null;
    const typeOnly =
      !!m[2] ||
      (names &&
        names.length > 0 &&
        names.every((n) => n.startsWith("type ")) &&
        !/^\s*\w/.test(m[3]));
    if (r) edges.push({ f, r, typeOnly, dyn: !!m[6] });
  }
const plug = (f) => f.match(/core-plugins\/([^/]+)/)?.[1];
const zone = (f) => (plug(f) ? "plugin" : f.split("/")[3]);
const LISTS = /src\/(server|client)\/plugins\.ts$|plugin-host.*gen\.ts$/;
const core = {};
for (const e of edges)
  if (plug(e.f) && !plug(e.r))
    (core[zone(e.r)] ??= new Map()).set(e.r, (core[zone(e.r)].get(e.r) ?? 0) + 1);
console.log("## distinct core files plugin folders import");
for (const [z, m] of Object.entries(core)) {
  const total = files.filter((f) => zone(f) === z).length;
  console.log(`${z}: ${m.size} of ${total} files`);
}
console.log(
  "\n## core files that import a plugin folder (list files and generated hosts left out)",
);
const c = {};
for (const e of edges)
  if (!plug(e.f) && plug(e.r) && !LISTS.test(e.f))
    (c[e.f] ??= []).push(
      e.r.replace("apps/web/src/core-plugins/", "") + (e.typeOnly ? " (type)" : ""),
    );
for (const [f, r] of Object.entries(c)) console.log(`${f}\t${r.join(", ")}`);
console.log(
  `files: ${Object.keys(c).length}; plugins named by the core: ${[
    ...new Set(
      Object.values(c)
        .flat()
        .map((x) => x.split("/")[0]),
    ),
  ]
    .sort()
    .join(", ")}`,
);
console.log("\n## plugin -> plugin");
const pp = {};
for (const e of edges) {
  const a = plug(e.f),
    b = plug(e.r);
  if (a && b && a !== b) pp[`${a} -> ${b}`] = (pp[`${a} -> ${b}`] ?? 0) + 1;
}
for (const [k, n] of Object.entries(pp).sort((a, b) => b[1] - a[1])) console.log(`${n}\t${k}`);
const g = new Map(files.map((f) => [f, []]));
for (const e of edges) if (!e.typeOnly && !e.dyn) g.get(e.f).push(e.r);
function scc(g) {
  let i = 0;
  const idx = new Map(),
    low = new Map(),
    st = [],
    on = new Set(),
    res = [];
  const rec = (v) => {
    idx.set(v, i);
    low.set(v, i++);
    st.push(v);
    on.add(v);
    for (const w of g.get(v)) {
      if (!idx.has(w)) {
        rec(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const c = [];
      let w;
      do {
        w = st.pop();
        on.delete(w);
        c.push(w);
      } while (w !== v);
      if (c.length > 1) res.push(c);
    }
  };
  for (const v of g.keys()) if (!idx.has(v)) rec(v);
  return res.sort((a, b) => b.length - a.length);
}
const s = scc(g);
console.log("\n## import cycles, static and value only (type-only and import() left out)");
for (const c of s)
  console.log(
    `${c.length} files; plugins in it: ${new Set(c.map(plug).filter(Boolean)).size}; core files: ${c.filter((f) => !plug(f)).length}`,
  );
const without = new Map([...g].map(([k, v]) => [k, k.endsWith("src/server/plugins.ts") ? [] : v]));
console.log(
  "largest cycle if server/plugins.ts imported nothing:",
  scc(without)
    .map((c) => c.length)
    .join(", ") || "none",
);
const big = new Set(s[0] ?? []);
console.log(
  "files in the largest cycle that import server/plugins.ts:",
  [...big].filter((f) => g.get(f).some((r) => r.endsWith("src/server/plugins.ts"))).join(", "),
);
console.log("\nlargest cycle files:\n" + [...big].sort().join("\n"));
