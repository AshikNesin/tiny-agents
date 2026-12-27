import { defineConfig } from "vite-plus";
import { existsSync } from "node:fs";
import path from "node:path";
import { MODULE_MOCK, PROCESS_REGISTRY_AUDIT, suitesMatching } from "./tests/isolated-suites";
import { DurationSequencer } from "./tests/sequencer";
import { parallelism } from "./scripts/lib/parallelism.mjs";

const rootDir = path.resolve();
const WORKERS_PER_CORE = 2;
const WORKER_GIB = 1.5;
const REPO_TYPECHECK_GIB = 3;
const REPO_TYPECHECK = process.env.REPO_TYPECHECK === "1";
const REPO_TYPECHECK_SUITES = [
  "tests/server/checks/kit-exports.test.ts",
  "tests/server/checks/typecheck-coverage.test.ts",
];

const MODULE_MOCK_SUITES = suitesMatching("tests/server", MODULE_MOCK, REPO_TYPECHECK_SUITES);

const REGISTRY_MUTATION_SUITES = ["tests/server/core/feature.test.ts"].filter((file) =>
  existsSync(path.join(rootDir, file)),
);

const ISOLATED_SUITES = [
  ...new Set([
    ...MODULE_MOCK_SUITES,
    ...suitesMatching("tests/server", PROCESS_REGISTRY_AUDIT),
    ...REGISTRY_MUTATION_SUITES,
  ]),
];

for (const key of [
  "PUSHOVER_API_TOKEN",
  "PUSHOVER_USER_KEY",
  "CLOUDFLARE_API_KEY",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_GATEWAY_ID",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "SENTRY_DSN",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "COPILOT_GITHUB_TOKEN",
  "GEMINI_API_KEY",
  "TINY_AIGW_BASE_URL",
  "TINY_AIGW_API_KEY",
]) {
  delete process.env[key];
}

export default defineConfig({
  root: ".",
  test: {
    sequence: { shuffle: true, sequencer: DurationSequencer },
    environment: "node",
    setupFiles: ["./tests/server/setup.ts"],
    maxWorkers: REPO_TYPECHECK ? 1 : parallelism(WORKERS_PER_CORE, WORKER_GIB),
    ...(REPO_TYPECHECK ? { maxConcurrency: parallelism(1, REPO_TYPECHECK_GIB) } : {}),
    projects: REPO_TYPECHECK
      ? [
          {
            extends: true,
            test: { name: "server:repo-typecheck", include: REPO_TYPECHECK_SUITES },
          },
        ]
      : [
          {
            extends: true,
            test: {
              name: "server",
              include: ["tests/server/**/*.test.ts"],
              exclude: [...REPO_TYPECHECK_SUITES, ...ISOLATED_SUITES],
              isolate: false,
            },
          },
          ...(ISOLATED_SUITES.length > 0
            ? [
                {
                  extends: true,
                  test: {
                    name: "server:isolated",
                    include: ISOLATED_SUITES,
                  },
                },
              ]
            : []),
          ...(process.env.ISOLATION_PROBES === "1"
            ? [
                {
                  extends: true,
                  test: {
                    name: "server:isolation-probes",
                    include: ["tests/server/checks/isolation-probes/*.probe.ts"],
                    isolate: false,
                  },
                },
              ]
            : []),
        ],
  },
  resolve: {
    alias: {
      "@groot/ai": path.resolve(rootDir, "packages/ai/src"),
      "@groot/core": path.resolve(rootDir, "packages/core/src"),
      "@groot/jobs/server": path.resolve(rootDir, "packages/jobs/src/server"),
    },
  },
});
