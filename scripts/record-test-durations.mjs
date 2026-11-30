import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { DURATIONS_FILE, RECORDED_TIMEOUT_SHARE } from "./check-test-slack.mjs";

const TIMING_REPORTER = fileURLToPath(new URL("./lib/test-timing-reporter.mjs", import.meta.url));
const SUITES = [
  { name: "server", args: ["exec", "vp", "test", "run", "--config", "vitest.config.server.ts"] },
  { name: "client", args: ["exec", "vp", "test", "run"] },
  {
    name: "repo-typecheck",
    args: ["exec", "vp", "test", "run", "--config", "vitest.config.server.ts"],
    env: { REPO_TYPECHECK: "1" },
  },
];

const byName = (entries) =>
  Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));

const dir = mkdtempSync(path.join(tmpdir(), "test-durations-"));
const files = {};
const tests = {};
try {
  for (const suite of SUITES) {
    const report = path.join(dir, `${suite.name}.json`);
    const timings = path.join(dir, `${suite.name}-tests.json`);
    console.log(`Running the ${suite.name} suite…`);
    const run = spawnSync(
      "pnpm",
      [
        ...suite.args,
        "--reporter=dot",
        "--reporter=json",
        `--reporter=${TIMING_REPORTER}`,
        `--outputFile.json=${report}`,
      ],
      {
        stdio: "inherit",
        env: { ...process.env, ...suite.env, NODE_ENV: "test", TEST_TIMING_FILE: timings },
      },
    );
    if (run.status !== 0) {
      throw new Error(`The ${suite.name} suite failed; durations not written.`);
    }
    const { testResults } = JSON.parse(readFileSync(report, "utf8"));
    for (const file of testResults) {
      const relative = path.relative(process.cwd(), file.name).split(path.sep).join("/");
      files[relative] = Math.max(1, Math.round(file.endTime - file.startTime));
    }
    for (const { file, name, ms, timeoutMs } of JSON.parse(readFileSync(timings, "utf8"))) {
      if (timeoutMs > 0 && ms >= timeoutMs * RECORDED_TIMEOUT_SHARE) {
        tests[`${file} > ${name}`] = { ms, timeoutMs };
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

writeFileSync(
  DURATIONS_FILE,
  `${JSON.stringify({ files: byName(files), tests: byName(tests) }, null, 2)}\n`,
);
console.log(
  `Wrote ${Object.keys(files).length} file durations and ${Object.keys(tests).length} slow tests to ${DURATIONS_FILE}.`,
);
