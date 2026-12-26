import { describe, expect, it } from "vite-plus/test";
import { selection } from "../../../scripts/test-selection.mjs";

const BASE = "0123456789abcdef0123456789abcdef01234567";

describe("test selection", () => {
  it("runs everything outside pull requests: the merge queue, pushes, manual runs", () => {
    for (const event of ["merge_group", "push", "workflow_dispatch"]) {
      expect(selection({ event, mergeBase: "", changedFiles: [] }).args).toEqual([]);
    }
  });

  it("selects the tests a pull request's diff can reach", () => {
    expect(
      selection({
        event: "pull_request",
        mergeBase: BASE,
        changedFiles: ["apps/web/src/server/api/ws/upgrade.ts", "docs/guides/testing.md"],
      }),
    ).toEqual({
      args: [`--changed=${BASE}`, "--passWithNoTests"],
      reason:
        "Selected: test files the 2 changed file(s) since 0123456 can reach. The merge queue runs everything.",
    });
  });

  it("selects for the Android app's manifest, which no test here reads", () => {
    expect(
      selection({ event: "pull_request", mergeBase: BASE, changedFiles: ["mobile/package.json"] })
        .args,
    ).toEqual([`--changed=${BASE}`, "--passWithNoTests"]);
  });

  it.each([
    "tests/server/setup.ts",
    "tests/client/setup.ts",
    "tests/test-clock.ts",
    "vitest.config.server.ts",
    "vite.config.ts",
    "apps/web/drizzle/0027_new.sql",
    "apps/web/src/server/db/schema.ts",
    "packages/core/src/database/schema.ts",
    "package.json",
    "packages/agent/package.json",
    "pnpm-lock.yaml",
    "tests/server/fixtures/db.ts",
    ".github/workflows/test.yml",
  ])("runs everything on a pull request that changes %s", (file) => {
    const { args, reason } = selection({
      event: "pull_request",
      mergeBase: BASE,
      changedFiles: ["apps/web/src/client/App.tsx", file],
    });
    expect(args).toEqual([]);
    expect(reason).toBe(
      `Full run: ${file} changed, and the import graph cannot see what it affects.`,
    );
  });

  it.each([
    "apps/web/src/server/api/ws/upgrade.ts",
    "packages/core/src/database/schema.ts",
    "scripts/seed.ts",
    "tests/e2e/home.spec.ts",
    "playwright.config.ts",
    ".github/workflows/test.yml",
  ])("runs the e2e suite on a pull request that changes %s", (file) => {
    const { run, reason } = selection({
      event: "pull_request",
      mergeBase: BASE,
      changedFiles: ["docs/adr/0154-x.md", file],
      suite: "e2e",
    });
    expect(run).toBe(true);
    expect(reason).toBe(`Full run: ${file} changed, so the e2e suite may see it.`);
  });

  it("skips the e2e suite on a pull request that changes nothing it loads, and says why", () => {
    expect(
      selection({
        event: "pull_request",
        mergeBase: BASE,
        changedFiles: [
          "docs/adr/0153-ci-installs-from-the-registry.md",
          "tests/server/checks/test-selection.test.ts",
          ".changeset/quicker-ci.md",
          "README.md",
          "mobile/android/app/build.gradle.kts",
        ],
        suite: "e2e",
      }),
    ).toEqual({
      run: false,
      args: [],
      reason:
        "Skipped: none of the 5 changed file(s) is under apps, packages, scripts or tests/e2e, the only trees the e2e suite loads.",
    });
  });

  it("runs the e2e suite outside a pull request, and when git cannot list the changed files", () => {
    for (const event of ["merge_group", "push", "workflow_dispatch"]) {
      expect(selection({ event, mergeBase: "", changedFiles: [], suite: "e2e" }).run).toBe(true);
    }
    expect(
      selection({ event: "pull_request", mergeBase: BASE, changedFiles: [], suite: "e2e" }).run,
    ).toBe(true);
  });

  it.each([
    "scripts/check-kit-exports.ts",
    "scripts/kit-export-removals.json",
    "apps/web/tsconfig.json",
    "tests/e2e/tsconfig.json",
    "tests/kit-consumers/consumer.tsx",
    "packages/ui/src/breadcrumb.tsx",
  ])("runs every tsc-heavy checker test on a pull request that changes %s", (file) => {
    expect(
      selection({
        event: "pull_request",
        mergeBase: BASE,
        changedFiles: ["apps/web/src/client/App.tsx", file],
        suite: "repo-typecheck",
      }),
    ).toEqual({
      args: [],
      reason: `Full run: ${file} changed, and the import graph cannot see what it affects.`,
    });
  });
});
