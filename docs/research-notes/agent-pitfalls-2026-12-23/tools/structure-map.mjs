import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const root = path.resolve(process.argv[2]);
const top = Number(process.argv[3] ?? 40);
const files = execSync("git ls-files", { cwd: root, maxBuffer: 1e9 })
  .toString()
  .trim()
  .split("\n")
  .filter((f) => existsSync(path.join(root, f)));
const isCode = (f) =>
  /\.(ts|tsx|mts|mjs|cjs|js|jsx|kt|kts)$/.test(f) && !/\.d\.ts$|min\.js$/.test(f);
const text = new Map();
const read = (f) =>
  text.get(f) ?? (text.set(f, readFileSync(path.join(root, f), "utf8")), text.get(f));
const lines = (f) => read(f).split("\n").length - 1;
const code = files.filter(isCode);
const area = (f) => {
  let m;
  if ((m = f.match(/^packages\/[^/]+/))) return m[0];
  if ((m = f.match(/^apps\/web\/src\/core-plugins/))) return m[0];
  if ((m = f.match(/^apps\/web\/src\/(client|server|shared)/))) return m[0];
  if (f.startsWith("mobile/android/"))
    return /src\/(test|androidTest)/.test(f) ? "mobile/android (tests)" : "mobile/android (main)";
  if ((m = f.match(/^tests\/[^/]+/))) return f.split("/").length > 2 ? m[0] : "tests (root)";
  return f.split("/")[0] + (f.includes("/") ? "/" : "");
};
const sizes = {};
for (const f of code) {
  const a = (sizes[area(f)] ??= { files: 0, lines: 0 });
  a.files++;
  a.lines += lines(f);
}
console.log("## sizes (code files, lines)");
for (const [a, s] of Object.entries(sizes).sort((x, y) => y[1].lines - x[1].lines))
  console.log(`${a}\t${s.files}\t${s.lines}`);
console.log(`TOTAL\t${code.length}\t${code.reduce((n, f) => n + lines(f), 0)}`);
const pk = {};
for (const p of files.filter((f) => /^(packages|apps)\/[^/]+\/package\.json$/.test(f))) {
  const j = JSON.parse(read(p));
  pk[j.name] = {
    dir: path.dirname(p),
    exports: j.exports,
    deps: { ...j.dependencies, ...j.peerDependencies },
  };
}
const set = new Set(files);
const tryFile = (b) => {
  b = path.posix.normalize(b);
  for (const c of [
    b,
    b + ".ts",
    b + ".tsx",
    b + ".mjs",
    b + ".js",
    b + "/index.ts",
    b + "/index.tsx",
    b.replace(/\.js$/, ".ts"),
    b.replace(/\.js$/, ".tsx"),
  ])
    if (set.has(c)) return c;
};
function resolve(from, s) {
  if (s.startsWith(".")) return tryFile(path.posix.join(path.posix.dirname(from), s));
  if (s.startsWith("@/")) return tryFile("apps/web/src/client/" + s.slice(2));
  const name = Object.keys(pk)
    .filter((n) => s === n || s.startsWith(n + "/"))
    .sort((a, b) => b.length - a.length)[0];
  if (!name) return;
  const { dir, exports: ex } = pk[name];
  const sub = "." + s.slice(name.length);
  let t = ex?.[sub];
  if (!t && ex)
    for (const [k, v] of Object.entries(ex))
      if (k.includes("*")) {
        const [a, b] = k.split("*");
        if (sub.startsWith(a) && sub.endsWith(b)) {
          t = JSON.parse(
            JSON.stringify(v).replaceAll("*", sub.slice(a.length, b ? -b.length : undefined)),
          );
          break;
        }
      }
  while (t && typeof t === "object") t = t.import ?? t.default ?? t.types ?? Object.values(t)[0];
  return (
    (t && tryFile(path.posix.join(dir, t))) ??
    tryFile(path.posix.join(dir, "src", sub)) ??
    `${dir}/(unresolved)${sub}`
  );
}
const RE =
  /(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[^;'"]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
const ts = code.filter((f) => /\.(ts|tsx|mjs)$/.test(f));
const out = new Map(),
  inn = new Map();
const pkgEdges = {};
const isTest = (f) =>
  f.startsWith("tests/") ||
  /\.test\.tsx?$/.test(f) ||
  f.startsWith("scripts/") ||
  f.startsWith(".");
for (const f of ts) {
  const o = new Set();
  for (const m of read(f).matchAll(RE)) {
    const s = m[2] ?? m[3];
    const r = resolve(f, s);
    o.add(r ?? s);
    if (r) {
      if (!inn.has(r)) inn.set(r, new Set());
      inn.get(r).add(f);
      const a = area(f),
        b = area(r);
      if (a !== b && !isTest(f)) {
        const k = `${a} -> ${b}`;
        pkgEdges[k] = (pkgEdges[k] ?? 0) + 1;
      }
    }
  }
  out.set(f, o);
}
console.log("\n## edges between areas (import statements, tests and scripts left out)");
for (const [k, n] of Object.entries(pkgEdges).sort()) console.log(`${n}\t${k}`);
const src = code.filter(
  (f) => !isTest(f) && !/src\/(test|androidTest)/.test(f) && /^(apps|packages|mobile)\//.test(f),
);
console.log(`\n## ${top} largest source files`);
for (const f of src.sort((a, b) => lines(b) - lines(a)).slice(0, top))
  console.log(`${lines(f)}\t${f}`);
console.log("\n## largest TS source files (Kotlin left out)");
for (const f of src.filter((f) => !/\.kts?$/.test(f)).slice(0, top))
  console.log(`${lines(f)}\t${f}`);
console.log("\n## largest test files");
for (const f of code
  .filter((f) => /^tests\/|\/(test|androidTest)\//.test(f))
  .sort((a, b) => lines(b) - lines(a))
  .slice(0, 12))
  console.log(`${lines(f)}\t${f}`);
const h = (n) => src.filter((f) => lines(f) > n).length;
console.log(`source files >300: ${h(300)}, >500: ${h(500)}, >700: ${h(700)}, >800: ${h(800)}`);
console.log("\n## fan-out (distinct imports)");
for (const [f, s] of [...out]
  .filter(([f]) => !isTest(f))
  .sort((a, b) => b[1].size - a[1].size)
  .slice(0, 25))
  console.log(`${s.size}\t${f}`);
const prodIn = (r) => [...inn.get(r)].filter((f) => !isTest(f)).length;
console.log("\n## fan-in (non-test importers / all importers)");
for (const r of [...inn.keys()].sort((a, b) => prodIn(b) - prodIn(a)).slice(0, 40))
  console.log(`${prodIn(r)}\t${inn.get(r).size}\t${r}`);
console.log("\n## directories with >40 files flat");
const d = {};
for (const f of files) {
  const k = path.dirname(f);
  d[k] = (d[k] ?? 0) + 1;
}
for (const [k, n] of Object.entries(d)
  .filter(([, n]) => n > 40)
  .sort((a, b) => b[1] - a[1]))
  console.log(`${n}\t${k}`);
console.log("\n## re-exporting files (>=5 export ... from)");
for (const [f, n, star] of ts
  .map((f) => [
    f,
    (read(f).match(/^export\s+(type\s+)?(\*|\{)[^;]*?\sfrom\s/gm) ?? []).length,
    (read(f).match(/^export\s+\*/gm) ?? []).length,
  ])
  .filter((x) => x[1] >= 5)
  .sort((a, b) => b[1] - a[1]))
  console.log(`${n} (${star} star)\t${inn.has(f) ? prodIn(f) : 0} importers\t${f}`);
const idx = new Map(),
  low = new Map(),
  st = [],
  on = new Set();
let i = 0;
const sccs = [];
const prod = ts.filter((f) => !isTest(f));
const ps = new Set(prod);
const valueOut = (f) => {
  const o = new Set();
  for (const m of read(f).matchAll(RE))
    if (!m[1] && !m[3]) {
      const r = resolve(f, m[2]);
      if (r && ps.has(r)) o.add(r);
    }
  return [...o];
};
function visit(v0) {
  const stack = [[v0, valueOut(v0), 0]];
  idx.set(v0, i);
  low.set(v0, i++);
  st.push(v0);
  on.add(v0);
  while (stack.length) {
    const fr = stack.at(-1);
    const [v, es] = fr;
    if (fr[2] < es.length) {
      const w = es[fr[2]++];
      if (!idx.has(w)) {
        idx.set(w, i);
        low.set(w, i++);
        st.push(w);
        on.add(w);
        stack.push([w, valueOut(w), 0]);
      } else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    } else {
      stack.pop();
      if (stack.length) {
        const p = stack.at(-1)[0];
        low.set(p, Math.min(low.get(p), low.get(v)));
      }
      if (low.get(v) === idx.get(v)) {
        const c = [];
        let w;
        do {
          w = st.pop();
          on.delete(w);
          c.push(w);
        } while (w !== v);
        if (c.length > 1) sccs.push(c);
      }
    }
  }
}
for (const f of prod) if (!idx.has(f)) visit(f);
console.log("\n## static value-import cycles (strongly connected groups)");
for (const c of sccs.sort((a, b) => b.length - a.length).slice(0, 10)) {
  const by = {};
  for (const f of c) {
    const k = f.split("/").slice(0, 6).join("/");
    by[k] = (by[k] ?? 0) + 1;
  }
  console.log(
    `${c.length} files:`,
    Object.entries(by)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([k, n]) => `${k}(${n})`)
      .join(", "),
  );
}
