import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { load } from "js-yaml";
import { expect, it } from "vite-plus/test";

type Step = { uses?: string; run?: string; with?: { cwd?: string } };
type Workflow = { jobs: { release: { steps: Step[] } } };

const workflow = load(readFileSync(".github/workflows/release.yml", "utf8")) as Workflow;

it("tags the commit main has when only the Android app has notes waiting", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "release-tag-"));
  const repo = path.join(dir, "repo");
  const bin = path.join(dir, "bin");
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Dev",
    GIT_AUTHOR_EMAIL: "dev@example.com",
    GIT_COMMITTER_NAME: "Dev",
    GIT_COMMITTER_EMAIL: "dev@example.com",
  };
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, env, encoding: "utf8" }).trim();
  try {
    mkdirSync(repo);
    mkdirSync(bin);
    writeFileSync(path.join(bin, "gh"), "#!/bin/sh\n");
    chmodSync(path.join(bin, "gh"), 0o755);
    execFileSync("git", ["init", "-q", "--bare", path.join(dir, "origin.git")]);
    git("init", "-q", "-b", "main");
    git("remote", "add", "origin", path.join(dir, "origin.git"));
    writeFileSync(path.join(repo, "package.json"), '{ "version": "1.2.3" }\n');
    writeFileSync(path.join(repo, "CHANGELOG.md"), "## 1.2.3\n\n- Fix the header.\n");
    git("add", ".");
    git("commit", "-q", "-m", "chore: version packages");
    const released = git("rev-parse", "HEAD");
    git("push", "-q", "origin", "main");

    const { steps } = workflow.jobs.release;
    for (const step of steps.slice(steps.findIndex((s) => s.uses?.startsWith("changesets/")))) {
      if (step.run) {
        const { status, stderr } = spawnSync("bash", ["-e", "-c", step.run], {
          cwd: repo,
          env,
          encoding: "utf8",
        });
        expect(status, stderr).toBe(0);
      } else if (step.with?.cwd === "mobile") {
        git("checkout", "-q", "-b", "changeset-release/main");
        git("commit", "-q", "--allow-empty", "-m", "chore: version packages");
      }
    }

    expect(git("ls-remote", "origin", "refs/tags/v1.2.3")).toBe(`${released}\trefs/tags/v1.2.3`);
    expect(git("branch", "--show-current")).toBe("changeset-release/main");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
