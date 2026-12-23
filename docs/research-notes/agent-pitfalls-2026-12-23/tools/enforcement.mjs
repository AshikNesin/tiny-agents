import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
const root = path.resolve(process.argv[2]);
const sh = (c) => execSync(c, { cwd: root, maxBuffer: 1e9 }).toString();
const files = sh("git ls-files")
  .trim()
  .split("\n")
  .filter((f) => existsSync(path.join(root, f)));
const read = (f) => readFileSync(path.join(root, f), "utf8");
const dir = (f) => {
  const p = f.split("/");
  return f.startsWith("apps/web/src/")
    ? p.slice(0, 4).join("/")
    : f.startsWith("packages/ui/vendor")
      ? "packages/ui/vendor"
      : /^(packages|tests)\//.test(f)
        ? p.slice(0, 2).join("/")
        : p[0];
};
const ts = files.filter((f) => /\.(ts|tsx|mts|mjs|cjs)$/.test(f));
const P = {
  "lint-disable": /(eslint|oxlint|biome)-(disable|ignore)/g,
  "@ts-ignore": /@ts-ignore|@ts-nocheck/g,
  "@ts-expect-error": /@ts-expect-error/g,
  "as any": /\bas any\b/g,
  "as unknown as": /\bas unknown as\b/g,
  "as never": /\bas never\b/g,
  ": any": /[:<,]\s*any\b(?=[\s,;>)\]])/g,
};
const t = {};
for (const f of ts) {
  const s = read(f);
  for (const [k, re] of Object.entries(P)) {
    const n = (s.match(re) ?? []).length;
    if (n) {
      (t[dir(f)] ??= {})[k] = (t[dir(f)]?.[k] ?? 0) + n;
    }
  }
}
console.log("## escape hatches by directory\ndir\t" + Object.keys(P).join("\t"));
for (const [d, r] of Object.entries(t).sort())
  console.log(
    d +
      "\t" +
      Object.keys(P)
        .map((k) => r[k] ?? 0)
        .join("\t"),
  );
console.log(
  "TOTAL\t" +
    Object.keys(P)
      .map((k) => Object.values(t).reduce((n, r) => n + (r[k] ?? 0), 0))
      .join("\t"),
);
const b = read("scripts/lint/boundaries.ts");
const chunks = b
  .split(/\n\s+id: "/)
  .slice(1)
  .map((c) => ({
    id: c.slice(0, c.indexOf('"')),
    ex: c.match(/except: \[([\s\S]*?)\]/)?.[1].match(/"[^"]+"/g) ?? [],
  }));
console.log(
  `\n## boundaries.ts: ${chunks.length} rule entries, ${new Set(chunks.map((c) => c.id)).size} ids`,
);
for (const c of chunks.filter((c) => c.ex.length))
  console.log(`${c.id}\t${c.ex.length} except entries`);
const size = (f) => {
  const j = JSON.parse(read(f));
  return (
    JSON.stringify(j).length +
    " bytes, " +
    (Array.isArray(j)
      ? j.length + " items"
      : Object.keys(j)
          .map(
            (k) =>
              `${k}:${Array.isArray(j[k]) ? j[k].length : typeof j[k] === "object" && j[k] ? Object.keys(j[k]).length : j[k]}`,
          )
          .slice(0, 8)
          .join(" "))
  );
};
console.log("\n## baselines");
for (const f of [
  "scripts/lint/outtrue-baseline.json",
  "scripts/lint/endpoints.json",
  "scripts/old-modules.json",
  "scripts/kit-export-removals.json",
  "knip.json",
])
  console.log(f, size(f).slice(0, 400));
const allow =
  /\b([A-Z][A-Z_]*(?:ALLOW|EXEMPT|EXCEPT|IGNORED?|KNOWN|SKIP|UNREACHED|GRANDFATHER|LEGACY|OUT_OF_SCOPE)[A-Z_]*|(?:ALLOW|EXEMPT|EXCEPT|IGNORED?|SKIP|UNREACHED|OUT_OF_SCOPE)[A-Z_]*)\b\s*(?::[^=]*)?=\s*/g;
console.log("\n## allowlist constants in gates and tests");
for (const f of files.filter((f) =>
  /^(scripts|tests)\/.*\.(ts|mjs|tsx)$|^mobile\/android\/.*Test\.kt$/.test(f),
))
  for (const m of read(f).matchAll(allow)) console.log(`${f}\t${m[1]}`);
const tests = files.filter((f) => /\.(test|spec|probe)\.(ts|tsx)$/.test(f));
const kt = files.filter((f) => /src\/(test|androidTest)\/.*Test\.kt$/.test(f));
console.log(
  `\n## tests\nTS test files: ${tests.length} (server ${tests.filter((f) => f.startsWith("tests/server")).length}, client ${tests.filter((f) => f.startsWith("tests/client")).length}, e2e ${tests.filter((f) => f.startsWith("tests/e2e")).length}, other ${tests.filter((f) => !f.startsWith("tests/")).length}); Kotlin test files: ${kt.length}; it()/test() calls: ${tests.reduce((n, f) => n + (read(f).match(/^\s*(it|test)(\.\w+(\([^\n]*?\))?)?\(/gm) ?? []).length, 0)}`,
);
const own = {},
  ext = {};
let ownFiles = new Set(),
  extFiles = new Set();
for (const f of files.filter((f) => /^tests\/.*\.tsx?$/.test(f)))
  for (const m of read(f).matchAll(/\bvi\.(?:mock|doMock)\(\s*(?:import\()?["'`]([^"'`]+)["'`]/g)) {
    const s = m[1];
    const first = /^(\.|@\/|@groot\/|@tiny-agents\/)/.test(s);
    const key = s.replace(/^(\.\.\/)+/, "");
    if (first) {
      own[key] = (own[key] ?? 0) + 1;
      ownFiles.add(f);
    } else {
      ext[key] = (ext[key] ?? 0) + 1;
      extFiles.add(f);
    }
  }
console.log(
  `vi.mock of repo code: ${Object.values(own).reduce((a, b) => a + b, 0)} calls in ${ownFiles.size} files (server ${[...ownFiles].filter((f) => f.startsWith("tests/server")).length}, client ${[...ownFiles].filter((f) => f.startsWith("tests/client")).length})`,
);
for (const [k, n] of Object.entries(own).sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${k}`);
console.log(
  `vi.mock of outside modules: ${Object.values(ext).reduce((a, b) => a + b, 0)} calls in ${extFiles.size} files`,
);
for (const [k, n] of Object.entries(ext).sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${k}`);
const spies = tests.reduce((n, f) => n + (read(f).match(/vi\.spyOn\(/g) ?? []).length, 0);
console.log(`vi.spyOn calls: ${spies}`);
const ft = {};
for (const f of tests.concat(files.filter((f) => /^tests\/.*fixtures/.test(f))))
  for (const m of read(f).matchAll(/\b([a-z]\w*ForTests)\(/g)) ft[m[1]] = (ft[m[1]] ?? 0) + 1;
console.log(
  `test-only setters (xForTests) called from tests: ${Object.keys(ft).length} distinct, ${Object.values(ft).reduce((a, b) => a + b, 0)} calls`,
);
const words = (f) => read(f).split(/\s+/).filter(Boolean).length;
console.log("\n## words an agent can be given");
for (const g of [
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
  /^mobile\/AGENTS\.md$/,
  /^\.agents\/.*\.md$/,
  /^\.claude\/.*\.md$/,
  /^docs\/adr\//,
  /^docs\/(features|guides|reference|design|examples)\//,
  /^docs\/research-notes\//,
]) {
  const m = files.filter((f) => g.test(f) && f.endsWith(".md"));
  console.log(`${g}\t${m.length} files\t${m.reduce((n, f) => n + words(f), 0)} words`);
}
console.log(
  "per-directory maps (README/AGENTS inside apps, packages):",
  files
    .filter((f) =>
      /^(apps|packages|tests|scripts|mobile)\/.*(README|AGENTS|CLAUDE|index)\.md$/i.test(f),
    )
    .join(", "),
);
