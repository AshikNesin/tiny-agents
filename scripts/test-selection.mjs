import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import process from "node:process";
import { pathToFileURL } from "node:url";

export const RUN_EVERYTHING = [
  /^tests\/server\/setup\.ts$/,
  /^tests\/client\/(shared-)?setup\.ts$/,
  /^tests\/test-clock\.ts$/,
  /^tests\/sequencer\.ts$/,
  /^tests\/isolated-suites\.ts$/,
  /^tests\/server\/fixtures\//,
  /^tests\/server\/helpers\.ts$/,
  /(^|\/)vitest\.config[^/]*\.ts$/,
  /(^|\/)vite\.config[^/]*\.ts$/,
  /^apps\/web\/drizzle\//,
  /(^|\/)schema\.ts$/,
  /^(?!mobile\/)(.*\/)?package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^tsconfig[^/]*\.json$/,
  /^\.github\/workflows\/test\.yml$/,
  /^\.github\/actions\//,
  /^scripts\/test-selection\.mjs$/,
];

const REPO_TYPECHECK_INPUTS = [
  ...RUN_EVERYTHING,
  /^scripts\//,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^tests\/kit-consumers\//,
  /^packages\/ui\/src\/breadcrumb\.tsx$/,
];

const E2E_UNREACHED =
  /^(?:docs\/|\.changeset\/|\.groot\/|mobile\/|site\/|store-assets\/|tests\/(?!e2e\/)|(?:[^/]+\/)*[^/]*\.md$)/;

const SUITES = {
  tests: RUN_EVERYTHING,
  "repo-typecheck": REPO_TYPECHECK_INPUTS,
  e2e: E2E_UNREACHED,
};

export function selection({ event, mergeBase, changedFiles, suite = "tests" }) {
  if (event !== "pull_request") {
    return { run: true, args: [], reason: `Full run: a ${event} event runs every test.` };
  }
  if (suite === "e2e") {
    const reached =
      changedFiles.length === 0
        ? "git could not list the changed files"
        : changedFiles.find((file) => !E2E_UNREACHED.test(file));
    if (reached) {
      return {
        run: true,
        args: [],
        reason: `Full run: ${reached} changed, so the e2e suite may see it.`,
      };
    }
    return {
      run: false,
      args: [],
      reason: `Skipped: none of the ${changedFiles.length} changed file(s) is under apps, packages, scripts or tests/e2e, the only trees the e2e suite loads.`,
    };
  }
  const trigger = changedFiles.find((file) => SUITES[suite].some((pattern) => pattern.test(file)));
  if (trigger) {
    return {
      args: [],
      reason: `Full run: ${trigger} changed, and the import graph cannot see what it affects.`,
    };
  }
  return {
    args: [`--changed=${mergeBase}`, "--passWithNoTests"],
    reason: `Selected: test files the ${changedFiles.length} changed file(s) since ${mergeBase.slice(0, 7)} can reach. The merge queue runs everything.`,
  };
}

function main() {
  const suite = process.argv[2] ?? "tests";
  if (!Object.hasOwn(SUITES, suite)) {
    console.error(`Usage: test-selection.mjs [${Object.keys(SUITES).join(" | ")}]`);
    process.exit(2);
  }
  const event = process.env.GITHUB_EVENT_NAME ?? "local";
  let mergeBase = "";
  let changedFiles = [];
  if (event === "pull_request") {
    const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
    mergeBase = git("merge-base", `origin/${process.env.GITHUB_BASE_REF}`, "HEAD");
    changedFiles = git("diff", "--name-only", mergeBase, "HEAD").split("\n").filter(Boolean);
  }
  const { args, run, reason } = selection({ event, mergeBase, changedFiles, suite });
  console.error(reason);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${reason}\n`);
  console.log(suite === "e2e" ? String(run) : args.join(" "));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
