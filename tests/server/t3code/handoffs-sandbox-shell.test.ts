import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import {
  branchOf,
  checkCommandOf,
  commitScript,
  prepareScript,
  removeScript,
  repoRef,
} from "../../../apps/web/src/core-plugins/t3code/server/handoffs.sandbox-shell";

const ID = "c0mw4lhjk0tiw1ly7bntcq1m9";
const BRANCH = "ta/fix-the-cart-total-tcq1m9";
const SHOP = { owner: "acme", name: "shop" };

let root: string;
let home: string;

function shell(script: string, stdin?: string) {
  const ran = spawnSync("sh", ["-c", script], {
    env: {
      PATH: process.env.PATH,
      HOME: home,
      GIT_CONFIG_GLOBAL: join(root, "gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
    },
    input: stdin ?? "",
    encoding: "utf8",
  });
  return { code: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

function git(args: string): string {
  const ran = shell(`git ${args}`);
  if (ran.code !== 0) throw new Error(`git ${args} failed: ${ran.stderr}`);
  return ran.stdout.trim();
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sandbox-shell-"));
  home = join(root, "home");
  writeFileSync(
    join(root, "gitconfig"),
    [
      `[url "file://${root}/remotes/"]`,
      "\tinsteadOf = https://github.com/",
      "[user]",
      "\tname = Test Owner",
      "\temail = owner@example.com",
      "[init]",
      "\tdefaultBranch = main",
    ].join("\n"),
  );
  const seed = join(root, "seed");
  git(`init -q ${seed}`);
  writeFileSync(join(seed, "cart.js"), "export const total = 1;\n");
  git(`-C ${seed} add -A`);
  git(`-C ${seed} commit -q -m first`);
  git(`clone -q --bare ${seed} ${root}/remotes/acme/shop`);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("the sandbox checkout scripts", () => {
  it("clone once and add one worktree on the run's own branch, however often they run", () => {
    const script = prepareScript(SHOP, ID, BRANCH);
    const first = shell(script);
    expect(first.code, first.stderr).toBe(0);
    const second = shell(script);
    expect(second.code, second.stderr).toBe(0);

    const run = join(home, "Code/.runs", ID);
    expect(first.stdout).toBe(`base=main\ndir=${run}\n`);
    expect(second.stdout).toBe(first.stdout);
    const worktrees = git(`-C ${home}/Code/shop worktree list --porcelain`)
      .split("\n")
      .filter((line) => line.startsWith("branch "));
    expect(worktrees).toEqual(["branch refs/heads/main", `branch refs/heads/${BRANCH}`]);
  });

  it("commit the run's changes once, push nothing themselves, and remove only the run's worktree", () => {
    expect(shell(prepareScript(SHOP, ID, BRANCH)).code).toBe(0);
    const run = join(home, "Code/.runs", ID);
    writeFileSync(join(run, "cart.js"), "export const total = 2;\n");

    const committed = shell(commitScript(ID, "main"), "Fix the cart total");
    expect(committed.stdout).toBe("ahead=1\n");
    expect(shell(commitScript(ID, "main"), "Fix the cart total").stdout).toBe("ahead=1\n");
    expect(git(`-C ${run} log --format=%s origin/main..HEAD`)).toBe("Fix the cart total");
    expect(git(`--git-dir ${root}/remotes/acme/shop branch --list`)).toBe("* main");

    expect(shell(removeScript(SHOP, ID)).code).toBe(0);
    expect(existsSync(run)).toBe(false);
    expect(existsSync(join(home, "Code/shop/cart.js"))).toBe(true);
    expect(shell(removeScript(SHOP, ID)).code).toBe(0);

    const again = shell(prepareScript(SHOP, ID, BRANCH));
    expect(again.code, again.stderr).toBe(0);
    expect(git(`-C ${run} log --format=%s -1`)).toBe("Fix the cart total");
  });
});

describe("naming and finding", () => {
  it("names the branch from the title and the hand-off's id", () => {
    expect(branchOf("Fix the cart total…", ID)).toBe(BRANCH);
    expect(branchOf("…", ID)).toBe("ta/change-tcq1m9");
  });

  it("takes owner/name and refuses a name that would leave ~/Code", () => {
    expect(repoRef("acme/shop")).toEqual(SHOP);
    expect(repoRef("acme/..")).toBeUndefined();
    expect(repoRef("acme/.runs")).toBeUndefined();
    expect(repoRef("acme/shop/extra")).toBeUndefined();
  });

  it("picks .agents/check, then verify, then test, and says when there is none", () => {
    const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });
    expect(checkCommandOf(`has .agents/check\n---\n${pkg({ verify: "x" })}`)).toBe(".agents/check");
    expect(checkCommandOf(`has pnpm-lock.yaml\n---\n${pkg({ verify: "x", test: "y" })}`)).toBe(
      "pnpm run verify",
    );
    expect(checkCommandOf(`---\n${pkg({ test: "vitest" })}`)).toBe("npm test");
    expect(
      checkCommandOf(`---\n${pkg({ test: 'echo "Error: no test specified" && exit 1' })}`),
    ).toBeNull();
    expect(checkCommandOf("---\n")).toBeNull();
  });
});
