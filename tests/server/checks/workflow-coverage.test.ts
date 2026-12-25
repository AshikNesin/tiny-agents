import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { load } from "js-yaml";
import { describe, expect, it, vi } from "vite-plus/test";
import { GATE_JOBS, gates, selectGates } from "../../../scripts/gates.mjs";
import { RUN_BUDGETS } from "../../../scripts/ci-budget.mjs";
import { workflowProblems, type Workflow } from "../../../scripts/lib/workflow-coverage";

const FILE = ".github/workflows/test.yml";
const real = () => load(readFileSync(FILE, "utf8")) as Workflow;
const problems = (workflow: Workflow) =>
  workflowProblems({
    file: FILE,
    workflow,
    gateJobs: GATE_JOBS,
    runBudgets: RUN_BUDGETS,
  });

describe("the Tests workflow", () => {
  const steps = (workflow: Workflow, job = "static") => workflow.jobs[job]!.steps!;

  it("runs every gate job once, times every phase and drops no shard", () => {
    expect(problems(real())).toEqual([]);
  });

  it("keeps the browser off Static, and the e2e shards in jobs of their own", () => {
    const workflow = real();
    const browser = (job: string) =>
      workflow.jobs[job]!.steps!.find((step) => step.uses === "./.github/actions/setup")!.with!
        .browser;
    expect(browser("static")).toBe("false");
    for (const job of ["build", "tests", "e2e"]) expect(browser(job), job).toBe("true");
    const runs = workflow.jobs.e2e!.steps!.map((step) => step.run ?? "");
    expect(runs.some((run) => run.startsWith("pnpm test:e2e"))).toBe(true);
    expect(
      runs.some((run) => run.includes("--project server") || run.startsWith("pnpm test:client")),
    ).toBe(false);
  });

  it("fails when a gate job's step is gone", () => {
    const workflow = real();
    workflow.jobs.static!.steps = steps(workflow).filter(
      (step) => step.run !== "pnpm verify:static --job lint",
    );
    expect(problems(workflow)).toContain(
      `${FILE} runs \`pnpm verify:static --job lint\` in 0 steps. It needs exactly one, so CI runs every gate in scripts/gates.mjs once.`,
    );
  });

  it("fails when a part is dropped from the matrix", () => {
    const workflow = real();
    workflow.jobs.tests!.strategy!.matrix!.part = [1];
    expect(problems(workflow)).toContain(
      `${FILE} job "tests" splits into 2 shards but its matrix lists part [1]. List [1,2], or a shard's files never run.`,
    );
  });

  it("fails when a phase's budget check is gone, or runs under another condition", () => {
    const workflow = real();
    workflow.jobs.build!.steps = steps(workflow, "build").filter(
      (step) => step.run !== "node scripts/ci-budget.mjs run build",
    );
    const lint = steps(workflow).find(
      (step) => step.run === "node scripts/ci-budget.mjs run lint",
    )!;
    lint.if = "always()";
    const found = problems(workflow);
    expect(found).toContain(
      `${FILE} checks the "build" budget (scripts/ci-budget.mjs) in 0 steps. It needs exactly one, after the phase's work.`,
    );
    expect(found).toContain(
      `${FILE} job "static" checks the "lint" budget under a different condition than the step before it, so the check can run without its phase or skip it.`,
    );
  });

  it("fails when the merge queue no longer runs it", () => {
    const workflow = real();
    delete workflow.on!.merge_group;
    expect(problems(workflow)).toContain(
      `${FILE} does not run on merge_group. The merge queue's full run is what keeps PR test selection honest.`,
    );
  });

  it("fails when a job is left out of the check a merge waits for", () => {
    const workflow = real();
    workflow.jobs["all-checks"]!.needs = ["static", "build", "tests", "e2e"];
    expect(problems(workflow)).toEqual([
      `${FILE} job "mobile" is not in the \`needs\` of "all-checks", so a pull request could merge while it fails. Add it there.`,
    ]);
  });

  it("fails when the check a merge waits for is renamed or can be skipped", () => {
    const wrong = `${FILE} needs a job "all-checks" with \`name: All checks\` and \`if: always()\`. The ruleset on main requires that check by name, and GitHub counts a skipped one as passed.`;
    const renamed = real();
    renamed.jobs["all-checks"]!.name = "Everything";
    expect(problems(renamed)).toEqual([wrong]);
    const skippable = real();
    delete skippable.jobs["all-checks"]!.if;
    expect(problems(skippable)).toEqual([wrong]);
  });

  it("fails a post-build check moved before the build", () => {
    const workflow = real();
    const closure = steps(workflow, "build").findIndex((step) => step.run === "pnpm check:closure");
    const [step] = steps(workflow, "build").splice(closure, 1);
    steps(workflow, "build").splice(3, 0, step!);
    expect(
      problems(workflow).some((p) =>
        p.includes('step "Runtime dependency closure" runs `pnpm check:closure` outside'),
      ),
    ).toBe(true);
  });

  it("fails a static check run outside the gates", () => {
    const workflow = real();
    steps(workflow).splice(3, 0, { name: "Extra", run: "pnpm exec tsc --noEmit" });
    expect(
      problems(workflow).some((p) =>
        p.includes('step "Extra" runs `tsc` outside the static gates'),
      ),
    ).toBe(true);
  });
});

describe("the check a merge waits for", () => {
  const verdict = (results: string) =>
    spawnSync("bash", ["-e", "-c", real().jobs["all-checks"]!.steps![0]!.run!], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, RESULTS: results },
    }).status;

  it("passes only when every job succeeded", () => {
    expect(verdict("success success")).toBe(0);
    for (const result of ["failure", "cancelled", "skipped"]) {
      expect(verdict(`success ${result}`), result).toBe(1);
      expect(verdict(`${result} success`), result).toBe(1);
    }
  });
});

describe("the Mobile workflow's changed paths", () => {
  const mobile = load(readFileSync(".github/workflows/mobile.yml", "utf8")) as Workflow;
  const script = mobile.jobs.changes!.steps!.find((step) => step.run)!.run!;

  function mobileAfter(file: string, base = "HEAD^1") {
    const dir = mkdtempSync(path.join(tmpdir(), "mobile-changes-"));
    const output = path.join(dir, "output");
    const env = { PATH: process.env.PATH, HOME: dir, BASE: base, GITHUB_OUTPUT: output };
    const setup = `git init -q . && git config user.email a@b.c && git config user.name a
      git commit -q --allow-empty -m base
      mkdir -p "$(dirname "$FILE")" && touch "$FILE" && git add "$FILE" && git commit -q -m change`;
    try {
      spawnSync("bash", ["-e", "-c", setup], { cwd: dir, env: { ...env, FILE: file } });
      expect(spawnSync("bash", ["-e", "-c", script], { cwd: dir, env }).status).toBe(0);
      return readFileSync(output, "utf8");
    } finally {
      rmSync(dir, { recursive: true });
    }
  }

  it("skips Android for a change that touches none of it, and runs it otherwise", () => {
    expect(mobileAfter("apps/web/a.ts")).toBe("mobile=false\n");
    expect(mobileAfter("mobile/android/a.kt")).toBe("mobile=true\n");
    expect(mobileAfter(".github/workflows/mobile.yml")).toBe("mobile=true\n");
    expect(mobileAfter("apps/web/src/shared/api/bots.ts")).toBe("mobile=true\n");
    expect(mobileAfter("mobile/android/app/src/test/resources/wire/enums.json")).toBe(
      "mobile=true\n",
    );
  });

  it("runs Android when git cannot find the base", () => {
    expect(mobileAfter("apps/web/a.ts", "")).toBe("mobile=true\n");
    expect(mobileAfter("apps/web/a.ts", "0".repeat(40))).toBe("mobile=true\n");
  });
});

describe("gate selection", () => {
  it("runs every gate without --job, and one job's gates with it", () => {
    expect(selectGates([]).gates).toEqual(gates);
    expect(selectGates(["--job", "migrations"]).gates?.map((gate) => gate.name)).toEqual([
      "Migrations are up to date with the schema",
      "Applied migrations unchanged",
    ]);
    expect(selectGates(["--job", "layout"]).gates?.map((gate) => gate.run)).toEqual([
      "pnpm check:layout",
    ]);
    expect(selectGates(["--job", "nope"]).error).toBe(
      'Unknown gate job "nope". Jobs: typecheck, lint, gates, migrations, layout.',
    );
  });

  it("puts every gate in exactly one CI job", () => {
    const inCi = GATE_JOBS.flatMap((job) => selectGates(["--job", job]).gates ?? []);
    expect(inCi.map((gate) => gate.name).sort()).toEqual(gates.map((gate) => gate.name).sort());
    expect(new Set(gates.map((gate) => gate.run)).size).toBe(gates.length);
  });
});

describe("budgets", () => {
  const timed = (startedSecondsAgo: number) =>
    spawnSync(process.execPath, ["scripts/ci-budget.mjs", "run", "lint"], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        CI_PHASE_AT: String(Math.floor(vi.getRealSystemTime() / 1000) - startedSecondsAgo),
      },
    });

  it("prints the time against the budget and passes a phase within it", () => {
    const result = timed(0);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^✓ lint: [01]s of a 10s budget\n$/);
  });

  it("warns about a phase past its budget, saying by how much, and still exits 0", () => {
    const result = timed(100);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toMatch(
      /^✗ lint: 10[01]s of a 10s budget, 9[01]s over\n::warning::lint took 10[01]s, over its 10s budget \(scripts\/ci-budget\.mjs\)\.\n$/,
    );
  });
});
