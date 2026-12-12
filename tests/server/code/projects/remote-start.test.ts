import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import {
  createWorkerHarness,
  type CodeWorker,
  type HarnessInstance,
  type WorkerStart,
} from "@tiny-agents/code/server";
import { codeThreads, db } from "../../../../apps/web/src/server/db";
import { finishTurn, offerPublisher } from "../../../../apps/web/src/server/api/code/code.finish";
import {
  createCodeHub,
  setCodeHub,
  type CodeHub,
} from "../../../../apps/web/src/server/api/code/code.hub";
import {
  startProjectThread,
  updateProject,
} from "../../../../apps/web/src/server/api/code/code.projects";
import { threadIndex } from "../../../../apps/web/src/server/api/code/code.store";
import { resetAppTables } from "../../fixtures";
import { sh } from "./local-exec";
import { seedProject, type ProjectFixture } from "./project-fixture";

const REPO = { owner: "acme", name: "web" };

function fakeWorker() {
  const starts: WorkerStart[] = [];
  const worker: CodeWorker = {
    id: "fake-cloud",
    label: "Fake Cloud",
    capabilities: { cancel: false, steer: true, idempotentStart: false },
    binding: { label: "Fake Cloud project", hint: "The project's id at Fake Cloud." },
    problem: () => undefined,
    async start(input) {
      starts.push(input);
      return { ref: "R-1", url: "https://fake.test/threads/R-1" };
    },
    async send() {},
    async status() {
      return { state: "running" };
    },
    async result() {
      return { summary: "" };
    },
  };
  return { worker, starts };
}

let fixture: ProjectFixture;
let hub: CodeHub;
let remote: HarnessInstance;
let starts: WorkerStart[];
let published: string[];
let stopPublishing: () => void;

beforeEach(async () => {
  await resetAppTables();
  const fake = fakeWorker();
  starts = fake.starts;
  remote = createWorkerHarness({
    worker: fake.worker,
    host: {
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      index: threadIndex,
      now: () => new Date(),
    },
    pollMs: 3_600_000,
  });
  hub = setCodeHub(createCodeHub({ instances: [remote], listDebounceMs: 5 }))!;
  fixture = await seedProject("fake-cloud");
  published = [];
  stopPublishing = offerPublisher(async (threadId) => {
    published.push(threadId);
    return { url: "https://github.com/acme/web/pull/9", draft: false };
  });
});

afterEach(async () => {
  stopPublishing();
  setCodeHub(undefined);
  fixture.cleanup();
  await resetAppTables();
});

const worktreesMade = () =>
  fixture.local.calls.filter((call) => call.command.includes("worktree add")).length;

describe("starting a project thread on a worker that works elsewhere", () => {
  it("refuses until the project has the worker's binding, naming what to set", async () => {
    await expect(
      startProjectThread(fixture.project, remote, { message: "Fix the null check" }),
    ).rejects.toThrow(
      "web has no Fake Cloud project yet. Set it in the project's settings, then start again.",
    );
    expect(starts).toEqual([]);
    expect(await db.$count(codeThreads)).toBe(0);
  });

  it("starts the worker on the repository with a free branch, and makes no worktree", async () => {
    await sh(fixture.local, `git -C ${fixture.bare} branch ta/fix-null-check main`);
    const project = await updateProject(fixture.project.id, {
      settings: { workers: { "fake-cloud": " proj-123 " } },
    });

    const started = await startProjectThread(project, remote, { message: "Fix the null check" });

    expect(started).toMatchObject({ branch: "ta/fix-null-check-2", worktree: null });
    expect(starts).toEqual([
      {
        key: started.nativeId,
        binding: "proj-123",
        repo: "acme/web",
        branch: "ta/fix-null-check-2",
        baseRef: "main",
        title: "Fix null check 2",
        brief: "Fix the null check",
      },
    ]);
    expect(await fixture.github.branchHead(REPO, "ta/fix-null-check-2")).toBeUndefined();
    const [row] = await db.select().from(codeThreads).where(eq(codeThreads.id, started.threadId));
    expect(row).toMatchObject({
      instanceId: "fake-cloud",
      nativeId: started.nativeId,
      projectId: project.id,
      branch: "ta/fix-null-check-2",
      worktree: null,
      title: "Fix null check 2",
      cwd: "acme/web",
      baseSha: await sh(fixture.local, `git -C ${fixture.bare} rev-parse main`),
    });
    expect(worktreesMade()).toBe(0);
  });

  it("puts the project's instructions before the brief", async () => {
    const project = await updateProject(fixture.project.id, {
      settings: { workers: { "fake-cloud": "proj-123" }, instructions: "Use pnpm." },
    });
    await startProjectThread(project, remote, { message: "Fix the null check" });
    expect(starts[0]!.brief).toBe(
      "The owner's instructions for this project:\nUse pnpm.\n----- END OF PROJECT INSTRUCTIONS -----\n\nFix the null check",
    );
  });

  it("refuses when the base branch is not on GitHub", async () => {
    const project = await updateProject(fixture.project.id, {
      baseBranch: "release",
      settings: { workers: { "fake-cloud": "proj-123" } },
    });
    await expect(
      startProjectThread(project, remote, { message: "Fix the null check" }),
    ).rejects.toThrow("acme/web has no release branch on GitHub.");
    expect(starts).toEqual([]);
  });
});

describe("finishTurn, for a thread whose worker pushes to GitHub", () => {
  async function startRemote(settings: { autoPublish?: boolean } = {}) {
    const project = await updateProject(fixture.project.id, {
      settings: { workers: { "fake-cloud": "proj-123" }, ...settings },
    });
    return startProjectThread(project, remote, { message: "Fix the null check" });
  }

  async function push(branch: string) {
    const clone = `${fixture.local.home}/pusher`;
    await sh(
      fixture.local,
      [
        `git clone --quiet ${fixture.bare} ${clone}`,
        `cd ${clone}`,
        `git checkout --quiet -b ${branch}`,
        `printf 'export const b = 2;\\n' > src/b.ts`,
        `git add -A && git commit --quiet -m 'Add b'`,
        `git push --quiet origin ${branch}`,
      ].join(" && "),
    );
  }

  it("says the branch is not on GitHub yet, and opens nothing", async () => {
    const { threadId } = await startRemote();
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["The branch `ta/fix-null-check` is not on acme/web yet, so nothing can be reviewed."],
    });
    expect(published).toEqual([]);
  });

  it("reports what the pushed branch holds and opens the pull request", async () => {
    const { threadId } = await startRemote();
    await push("ta/fix-null-check");
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: [
        "Branch `ta/fix-null-check`: 1 commit(s), 1 file(s), +0 -0.",
        "Pull request: https://github.com/acme/web/pull/9",
      ],
    });
    expect(published).toEqual([threadId]);
  });

  it("opens no pull request when the project turned that off", async () => {
    const { threadId } = await startRemote({ autoPublish: false });
    await push("ta/fix-null-check");
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["Branch `ta/fix-null-check`: 1 commit(s), 1 file(s), +0 -0."],
    });
    expect(published).toEqual([]);
  });
});
