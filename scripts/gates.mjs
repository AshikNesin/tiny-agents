import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const MIGRATIONS_DIR = "apps/web/drizzle";

const incremental = (program) =>
  `--incremental --tsBuildInfoFile node_modules/.cache/tsc/${program}.tsbuildinfo`;

const GIB = 1024 ** 3;

const DEFAULT_GATE_GIB = 0.25;

const MEMORY_SHARE = 0.75;

export const GATE_JOBS = ["typecheck", "lint", "gates", "migrations", "layout"];

export const gates = [
  {
    name: "Typecheck (server)",
    job: "typecheck",
    run: `pnpm exec tsc --noEmit ${incremental("server")}`,
    gib: 2.5,
  },
  {
    name: "Typecheck (client)",
    job: "typecheck",
    run: `pnpm typecheck:client ${incremental("client")}`,
    gib: 2,
  },
  {
    name: "Typecheck (e2e tests)",
    job: "typecheck",
    run: `pnpm typecheck:e2e ${incremental("e2e")}`,
    gib: 1.25,
  },
  {
    name: "Typecheck kit consumers",
    job: "typecheck",
    run: `pnpm typecheck:kit ${incremental("kit")}`,
    gib: 0.75,
  },
  {
    name: "Typecheck (app projects)",
    job: "typecheck",
    run: "pnpm run --if-present typecheck:app",
  },
  { name: "Lint & format check", job: "lint", run: "pnpm check" },
  {
    name: "Typecheck coverage",
    job: "gates",
    run: "pnpm exec tsx scripts/check-typecheck-coverage.ts",
  },
  {
    name: "Kit export guard",
    job: "gates",
    run: "pnpm exec tsx scripts/check-kit-exports.ts --base origin/${GITHUB_BASE_REF:-main}",
  },
  { name: "Changeset gate", run: "pnpm check:changesets --base origin/${GITHUB_BASE_REF:-main}" },
  {
    name: "Merges with main",
    run: "pnpm check:merge-main --base origin/${GITHUB_BASE_REF:-main}",
  },
  { name: "Checks coverage", run: "pnpm check:coverage" },
  { name: "Doc references", run: "pnpm check:doc-refs" },
  { name: "ADR index", run: "pnpm check:adr-index" },
  { name: "Action pinning", run: "pnpm check:action-pinning" },
  { name: "Rule table", run: "pnpm exec tsx scripts/check-rule-table.ts" },
  { name: "Agent text budget", run: "pnpm exec tsx scripts/check-agent-text.ts" },
  { name: "Dead code", run: "pnpm check:dead" },
  { name: "Design tokens", run: "pnpm check:tokens" },
  { name: "pnpm policy", run: "pnpm check:pnpm-policy" },
  { name: "Old modules", run: "pnpm check:old-modules" },
  { name: "Duplicate functions", run: "pnpm check:duplicates" },
  { name: "No comments", run: "pnpm check:comments" },
  { name: "Layout at phone width", job: "layout", exclusive: true, run: "pnpm check:layout" },
  {
    name: "Plugin shape and plugin hosts",
    run: "NODE_ENV=test pnpm exec vp test run --config vitest.config.server.ts --project server --maxWorkers=1 --testTimeout=20000 tests/server/checks/plugin-shape.test.ts tests/server/api/plugin-host.test.ts",
  },
  { name: "Test timeout slack", run: "pnpm check:test-slack" },
  {
    name: "Endpoint ratchet",
    run: "pnpm check:endpoints --base origin/${GITHUB_BASE_REF:-main}",
  },
  {
    name: "Migrations are up to date with the schema",
    job: "migrations",
    exclusive: true,
    run: migrationsMatchSchema,
  },
  {
    name: "Applied migrations unchanged",
    job: "migrations",
    exclusive: true,
    run: "pnpm check:migrations-immutable --base origin/${GITHUB_BASE_REF:-main}",
  },
];

function sh(command) {
  return spawnSync(command, { shell: true, stdio: "inherit" }).status === 0;
}

function readTree(dir) {
  return new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = path.join(entry.parentPath, entry.name);
        return [file, readFileSync(file, "utf8")];
      }),
  );
}

function restoreTree(dir, before) {
  const after = readTree(dir);
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
    (file) => before.get(file) !== after.get(file),
  );
  for (const file of changed) {
    if (before.has(file)) writeFileSync(file, before.get(file));
    else unlinkSync(file);
  }
  return changed;
}

function migrationsMatchSchema() {
  const before = readTree(MIGRATIONS_DIR);
  const generated = sh("pnpm db:generate --name ci-check");
  const changed = restoreTree(MIGRATIONS_DIR, before);
  if (!generated) return false;
  if (changed.length === 0) return true;
  console.error(
    `Schema changed without a migration. Run 'pnpm db:generate' and commit ${MIGRATIONS_DIR}.`,
  );
  for (const file of changed) console.error(`  ${file}`);
  return false;
}

function runGate(gate) {
  const started = performance.now();
  const done = (passed, output) => ({
    passed,
    output,
    seconds: (performance.now() - started) / 1000,
  });
  if (typeof gate.run === "function") {
    return Promise.resolve(done(gate.run(), ""));
  }
  return new Promise((resolve) => {
    const child = spawn(gate.run, { shell: true, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => chunks.push(chunk));
    child.on("close", (code) => resolve(done(code === 0, Buffer.concat(chunks).toString())));
  });
}

export function pool(list, limit, run, memory = Number.POSITIVE_INFINITY) {
  const results = Array.from({ length: list.length });
  const weight = (item) => (item.gib ?? DEFAULT_GATE_GIB) * GIB;
  let next = 0;
  let running = 0;
  let reserved = 0;
  return new Promise((resolve) => {
    const fill = () => {
      if (next === list.length && running === 0) {
        resolve(results);
        return;
      }
      while (
        next < list.length &&
        running < limit &&
        (running === 0 || reserved + weight(list[next]) <= memory)
      ) {
        const at = next++;
        const cost = weight(list[at]);
        running++;
        reserved += cost;
        Promise.resolve(run(list[at])).then((result) => {
          results[at] = result;
          running--;
          reserved -= cost;
          fill();
        });
      }
    };
    fill();
  });
}

export function selectGates(argv) {
  const at = argv.indexOf("--job");
  if (at === -1) return { gates };
  const job = argv[at + 1];
  if (!GATE_JOBS.includes(job)) {
    return { error: `Unknown gate job "${job}". Jobs: ${GATE_JOBS.join(", ")}.` };
  }
  return { gates: gates.filter((gate) => (gate.job ?? "gates") === job) };
}

async function runGates() {
  const inActions = process.env.GITHUB_ACTIONS === "true";
  const selected = selectGates(process.argv.slice(2));
  if (selected.error) {
    console.error(selected.error);
    process.exit(2);
  }
  const report = (gate, result) => {
    console.log(inActions ? `::group::${gate.name}` : `\n▶ ${gate.name}`);
    if (result.output) process.stdout.write(result.output);
    if (inActions) console.log("::endgroup::");
    const seconds = result.seconds.toFixed(1);
    if (result.passed) {
      console.log(`✓ ${gate.name} (${seconds}s)`);
      return;
    }
    const rerun = typeof gate.run === "string" ? ` Rerun it alone with: ${gate.run}` : "";
    console.error(`${inActions ? "::error::" : ""}✗ ${gate.name} failed (${seconds}s).${rerun}`);
  };
  const together = selected.gates.filter((gate) => !gate.exclusive);
  const alone = selected.gates.filter((gate) => gate.exclusive);
  const results = await pool(
    together,
    availableParallelism(),
    async (gate) => {
      const result = await runGate(gate);
      report(gate, result);
      return result;
    },
    totalmem() * MEMORY_SHARE,
  );
  for (const gate of alone) {
    const result = await runGate(gate);
    report(gate, result);
    results.push(result);
  }
  const failed = results.filter((result) => !result.passed).length;
  if (failed > 0) {
    console.error(`\n${failed} of ${results.length} static gates failed.`);
    process.exitCode = 1;
    return;
  }
  console.log(`\nAll ${results.length} static gates passed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runGates();
