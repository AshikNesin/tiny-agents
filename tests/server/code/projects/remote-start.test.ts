import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import {
  createWorkerHarness,
  type BindingChoice,
  type CodeWorker,
  type WorkerResult,
  type WorkerHarness,
  type WorkerStart,
} from "@tiny-agents/code/server";
import { codeThreads, db } from "../../../../apps/web/src/server/db";
import {
  finishTurn,
  offerPublisher,
  offerPullRecorder,
} from "../../../../apps/web/src/server/api/code/code.finish";
import { recordWorkerPull } from "../../../../apps/web/src/server/api/pulls/pulls.service";
import { pullsOf } from "../../../../apps/web/src/server/api/pulls/pulls.store";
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
import type { BindingChoiceView } from "../../../../apps/web/src/shared/api/code";
import { api, createTestApp } from "../../helpers";
import { authToken, resetAppTables } from "../../fixtures";
import { sh } from "./local-exec";
import { seedProject, type ProjectFixture } from "./project-fixture";

const REPO = { owner: "acme", name: "web" };

let choices: BindingChoice[] | undefined;
let refusal: string | undefined;
let startFailure: Error | undefined;
let startNotice: string | undefined;
let workerState: "running" | "idle" = "running";
let workerResult: WorkerResult = { summary: "" };

function fakeWorker() {
  const starts: WorkerStart[] = [];
  const worker: CodeWorker = {
    id: "fake-cloud",
    label: "Fake Cloud",
    capabilities: { cancel: false, steer: true, idempotentStart: false },
    binding: {
      label: "Fake Cloud project",
      hint: "The project's id at Fake Cloud.",
      async suggest() {
        if (!choices) throw new Error("Fake Cloud is not answering");
        return choices;
      },
    },
    problem: () => undefined,
    async check() {
      return refusal;
    },
    async start(input) {
      if (startFailure) throw startFailure;
      starts.push(input);
      return {
        ref: "R-1",
        url: "https://fake.test/threads/R-1",
        ...(startNotice ? { notice: startNotice } : {}),
      };
    },
    async send() {},
    async status() {
      return { state: workerState };
    },
    async result() {
      return workerResult;
    },
  };
  return { worker, starts };
}

let fixture: ProjectFixture;
let hub: CodeHub;
let remote: WorkerHarness;
let starts: WorkerStart[];
let published: string[];
let stopPublishing: () => void;

beforeEach(async () => {
  await resetAppTables();
  choices = [];
  refusal = undefined;
  startFailure = undefined;
  startNotice = undefined;
  workerState = "running";
  workerResult = { summary: "" };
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
    settleMs: 0,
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
      "web has no Fake Cloud project yet. Set it in the project's settings, then start again. None of its projects is a checkout of acme/web.",
    );
    expect(starts).toEqual([]);
    expect(await db.$count(codeThreads)).toBe(0);
  });

  it("uses and saves the worker's only project that is a checkout of the repository", async () => {
    choices = [
      { value: "proj-other", label: "other · acme/api", matchesRepo: false },
      { value: "proj-web", label: "web · acme/web", matchesRepo: true },
    ];
    await startProjectThread(fixture.project, remote, { message: "Fix the null check" });
    expect(starts.map((start) => start.binding)).toEqual(["proj-web"]);
    const saved = await db.query.codeProjects.findFirst();
    expect(JSON.parse(saved!.settings).workers).toEqual({ "fake-cloud": "proj-web" });
  });

  it("hands the worker who asked and returns what the worker says the owner must hear", async () => {
    choices = [{ value: "proj-web", label: "web · acme/web", matchesRepo: true }];
    startNotice =
      "The orchestrator thread is gone, so this runs in its own thread. Tell the owner.";
    const started = await startProjectThread(fixture.project, remote, {
      message: "Fix the null check",
      requester: "Shop bot",
    });
    expect(started.notice).toBe(
      "The orchestrator thread is gone, so this runs in its own thread. Tell the owner.",
    );
    expect(starts.map((start) => start.requester)).toEqual(["Shop bot"]);
  });

  it("refuses to guess when several of the worker's projects are checkouts", async () => {
    choices = [
      { value: "proj-a", label: "web · acme/web", matchesRepo: true },
      { value: "proj-b", label: "web-2 · acme/web", matchesRepo: true },
    ];
    await expect(
      startProjectThread(fixture.project, remote, { message: "Fix the null check" }),
    ).rejects.toThrow(
      "web has no Fake Cloud project yet. Set it in the project's settings, then start again. 2 of its projects are checkouts of acme/web: web · acme/web; web-2 · acme/web.",
    );
    expect(starts).toEqual([]);
  });

  it("says why when the worker cannot list its projects", async () => {
    choices = undefined;
    await expect(
      startProjectThread(fixture.project, remote, { message: "Fix the null check" }),
    ).rejects.toThrow(
      "web has no Fake Cloud project yet. Set it in the project's settings, then start again. Looking one up failed: Fake Cloud is not answering",
    );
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

  it("opens none itself and links the ones the worker opened, when the worker owns pull requests", async () => {
    const { threadId } = await startRemote();
    await push("ta/fix-null-check");
    const opened = await fixture.github.createPull(REPO, {
      head: "ta/fix-null-check",
      base: "main",
      title: "Fix the null check",
      body: "",
      draft: false,
    });
    const earlier = await fixture.github.createPull(REPO, {
      head: "ta/fix-null-check-0",
      base: "main",
      title: "First try",
      body: "",
      draft: false,
    });
    await fixture.github.merge(REPO, earlier.number, "squash");
    const stopRecording = offerPullRecorder(recordWorkerPull);
    workerState = "idle";
    workerResult = {
      summary: "Done.",
      workerPullRequests: [
        { url: "https://github.com/acme/web/pull/1", state: "open" },
        { url: "https://github.com/acme/web/pull/2", state: "merged" },
        { url: "https://github.com/other/repo/pull/5", state: "open" },
      ],
    };
    await remote.poll();
    await remote.poll();
    try {
      expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
        bounced: false,
        lines: [
          "Pull request (open), opened by Fake Cloud: https://github.com/acme/web/pull/1",
          "Pull request (merged), opened by Fake Cloud: https://github.com/acme/web/pull/2",
          "Pull request (open), opened by Fake Cloud: https://github.com/other/repo/pull/5 (not linked here)",
        ],
      });
    } finally {
      stopRecording();
    }
    expect(published).toEqual([]);
    expect(opened.number).toBe(1);
    expect((await pullsOf(threadId)).map((pull) => [pull.number, pull.state]).sort()).toEqual([
      [1, "open"],
      [2, "merged"],
    ]);
  });

  it("says so when the worker owns pull requests and opened none", async () => {
    const { threadId } = await startRemote();
    workerState = "idle";
    workerResult = { summary: "Nothing to change.", workerPullRequests: [] };
    await remote.poll();
    await remote.poll();
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["Fake Cloud opened no pull request."],
    });
    expect(published).toEqual([]);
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

describe("the outside worker routes", () => {
  const app = createTestApp();

  it("checks a worker on demand and answers with its new status", async () => {
    const token = await authToken("remote-check@example.com");
    refusal = "Fake Cloud refused the token.";
    const failed = await api<{ status: unknown }>(app, "/api/v1/code/workers/fake-cloud/check", {
      method: "POST",
      token,
    });
    expect(failed.status).toBe(200);
    expect(failed.body.data).toEqual({
      status: { state: "disabled", detail: "Fake Cloud refused the token." },
    });
    expect(hub.statuses()["fake-cloud"]).toEqual({
      state: "disabled",
      detail: "Fake Cloud refused the token.",
    });

    refusal = undefined;
    const fixed = await api<{ status: unknown }>(app, "/api/v1/code/workers/fake-cloud/check", {
      method: "POST",
      token,
    });
    expect(fixed.body.data).toEqual({ status: { state: "connected" } });

    const missing = await api(app, "/api/v1/code/workers/nope/check", { method: "POST", token });
    expect(missing.status).toBe(404);
  });

  it("lists the worker's projects for a project, the repository's checkouts first", async () => {
    const token = await authToken("remote-choices@example.com");
    choices = [
      { value: "P-9", label: "web · acme/web", matchesRepo: true },
      { value: "P-2", label: "scratch · /srv/scratch", matchesRepo: false },
    ];
    const listed = await api<BindingChoiceView[]>(
      app,
      `/api/v1/code/projects/${fixture.project.id}/workers/fake-cloud/choices`,
      { token },
    );
    expect(listed.status).toBe(200);
    expect(listed.body.data).toEqual(choices);

    choices = undefined;
    const down = await api(
      app,
      `/api/v1/code/projects/${fixture.project.id}/workers/fake-cloud/choices`,
      { token },
    );
    expect(down.status).toBe(424);
    expect(JSON.stringify(down.body)).toContain("Fake Cloud is not answering");
  });
});

describe("the changes of a thread an outside worker does", () => {
  const app = createTestApp();

  it("shows the branch the worker pushed, read-only, and says so before it has pushed", async () => {
    const token = await authToken("remote-changes@example.com");
    const project = await updateProject(fixture.project.id, {
      settings: { workers: { "fake-cloud": "proj-123" } },
    });
    const started = await startProjectThread(project, remote, { message: "Add b" });
    const thread = `/api/v1/code/threads/${encodeURIComponent(started.threadId)}`;

    const early = await api(app, `${thread}/review/files`, { token });
    expect(early.status).toBe(404);
    expect(early.body.error?.message).toBe(
      "Fake Cloud has not pushed ta/add-b to GitHub yet, so there are no changes to show.",
    );

    const clone = `${fixture.local.home}/worker-clone`;
    await sh(
      fixture.local,
      [
        `git clone --quiet ${fixture.bare} ${clone}`,
        `cd ${clone}`,
        `git checkout --quiet -b ta/add-b`,
        `printf 'export const b = 2;\\n' > src/b.ts`,
        `git add -A`,
        `git commit --quiet -m "Add b"`,
        `git push --quiet origin ta/add-b`,
      ].join(" && "),
    );

    const changed = await api<Array<{ path: string }>>(app, `${thread}/review/files`, { token });
    expect(changed.status).toBe(200);
    expect(changed.body.data!.map((file) => file.path)).toEqual(["src/b.ts"]);
    const read = await api<{ newContent: string }>(app, `${thread}/review/file?path=src/b.ts`, {
      token,
    });
    expect(read.body.data!.newContent).toBe("export const b = 2;\n");

    const edit = await api(app, `${thread}/review/file`, {
      method: "PUT",
      token,
      json: { path: "src/b.ts", original: "export const b = 2;\n", content: "oops\n" },
    });
    expect(edit.status).toBe(400);
    expect(edit.body.error?.message).toBe(
      "This thread's work lives with its outside worker; this is a read-only copy of its branch.",
    );
  });
});

describe("a worker that refuses to start", () => {
  it("answers 424 with the worker's own reason instead of an unexplained 500, and keeps no thread", async () => {
    const app = createTestApp();
    const token = await authToken("remote-refused@example.com");
    await updateProject(fixture.project.id, {
      settings: { workers: { "fake-cloud": "proj-123" } },
    });
    startFailure = new Error("Fake Cloud answered 404: Project not found (POST /threads).");

    const res = await api(app, "/api/v1/code/threads", {
      method: "POST",
      token,
      json: {
        projectId: fixture.project.id,
        instanceId: "fake-cloud",
        message: "Fix the null check",
      },
    });

    expect(res.status).toBe(424);
    expect(res.body.error?.message).toBe(
      "Fake Cloud answered 404: Project not found (POST /threads).",
    );
    expect(await db.$count(codeThreads)).toBe(0);
    expect(await hub.instance("fake-cloud")!.listThreads("active")).toEqual([]);
  });
});
