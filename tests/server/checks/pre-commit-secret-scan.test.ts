import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

const repoRoot = process.cwd();
const COPIED = [".vite-hooks", ".gitleaks.toml", "scripts/gitleaks.sh", "scripts/gitleaks-pin.sh"];
const GIT_IDENTITY = [
  ["-c", "user.name=Dev"],
  ["-c", "user.email=dev@example.com"],
  ["-c", "commit.gpgsign=false"],
  ["-c", "core.hooksPath=.vite-hooks/_"],
].flat();
const DEAD_PROXY = "http://127.0.0.1:9";

const dirs: string[] = [];
const scratch = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function stubVp() {
  const bin = scratch("pre-commit-bin-");
  writeFileSync(path.join(bin, "vp"), "#!/bin/sh\nexit 0\n");
  chmodSync(path.join(bin, "vp"), 0o755);
  return bin;
}

function commitStaged(file: string, body: string, base: NodeJS.ProcessEnv) {
  const dir = scratch("pre-commit-repo-");
  const env = { ...base, PATH: `${stubVp()}${path.delimiter}${base.PATH ?? ""}` };
  const git = (...args: string[]) =>
    spawnSync("git", [...GIT_IDENTITY, ...args], { cwd: dir, env, encoding: "utf8" });
  for (const entry of COPIED) {
    cpSync(path.join(repoRoot, entry), path.join(dir, entry), { recursive: true });
  }
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-q", "--no-verify", "-m", "base");
  mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
  writeFileSync(path.join(dir, file), body);
  git("add", file);
  const run = git("commit", "-q", "-m", "add the file");
  const commits = Number(git("rev-list", "--count", "HEAD").stdout.trim());
  return { status: run.status, out: `${run.stdout}${run.stderr}`, commits };
}

const withoutGitleaks = (entries: string) =>
  entries
    .split(path.delimiter)
    .filter((entry) => entry !== "" && !existsSync(path.join(entry, "gitleaks")))
    .join(path.delimiter);

describe("the pre-commit secret scan", () => {
  beforeAll(() => {
    execFileSync("sh", [path.join(repoRoot, "scripts", "gitleaks.sh")], { encoding: "utf8" });
  }, 180_000);

  it("refuses a staged quoted password literal", () => {
    const run = commitStaged(
      "scripts/seed-user.mjs",
      'export const user = { password: "literal-pass" };\n',
      process.env,
    );
    expect(run.status).not.toBe(0);
    expect(run.out).toContain("generic-password-assignment");
    expect(run.commits).toBe(1);
  });

  it("commits a password the code generates", () => {
    const run = commitStaged(
      "scripts/seed-user.mjs",
      'import { randomUUID } from "node:crypto";\nexport const user = { password: randomUUID() };\n',
      process.env,
    );
    expect(run.status).toBe(0);
    expect(run.commits).toBe(2);
  });

  it("fails the commit, naming the fix, when gitleaks is missing and cannot be downloaded", () => {
    const run = commitStaged("scripts/seed-user.mjs", "export const user = {};\n", {
      ...process.env,
      PATH: withoutGitleaks(process.env.PATH ?? ""),
      XDG_CACHE_HOME: scratch("pre-commit-cache-"),
      HTTPS_PROXY: DEAD_PROXY,
      https_proxy: DEAD_PROXY,
      HTTP_PROXY: DEAD_PROXY,
      http_proxy: DEAD_PROXY,
      ALL_PROXY: DEAD_PROXY,
      NO_PROXY: "",
      no_proxy: "",
    });
    expect(run.status).not.toBe(0);
    expect(run.out).toContain("could not be downloaded");
    expect(run.out).toContain("Fix: reconnect and commit again");
    expect(run.commits).toBe(1);
  });
});
