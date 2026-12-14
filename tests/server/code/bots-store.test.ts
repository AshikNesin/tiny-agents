import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { HarnessError } from "@tiny-agents/code/server";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createCodeToolkit } from "../../../packages/agent/src/toolkits/code";
import { effectivePermission } from "../../../packages/agent/src/capabilities";
import { defaultPermission } from "../../../packages/agent/src/wire";
import {
  db,
  bots,
  codeHandoffs,
  codeProjects,
  codeThreads,
  tasks,
} from "../../../apps/web/src/server/db";
import { codeStore } from "../../../apps/web/src/server/api/code/code.bots";
import { threadKey, threadRef } from "../../../apps/web/src/server/api/code/code.threads";
import { createCodeHub, setCodeHub } from "../../../apps/web/src/server/api/code/code.hub";
import { finishHandoffOnce } from "../../../apps/web/src/server/api/code/code.handoffs";
import { isFollowed } from "../../../apps/web/src/server/api/code/code.store";
import { installAppForTests } from "../../../apps/web/src/server/app-root";
import { eventually, resetAppTables, TEST_MODEL } from "../fixtures";
import { seedProject, type ProjectFixture } from "./projects/project-fixture";
import { runsOf } from "../../../apps/web/src/server/api/code/code.runs";
import { fakeHarness, type FakeHarness } from "./fake-harness";

let native: FakeHarness;
let fake: FakeHarness;
let fixture: ProjectFixture;

afterEach(async () => {
  setCodeHub(undefined);
  fixture.cleanup();
});
beforeEach(async () => {
  await resetAppTables();
  native = Object.assign(fakeHarness("pi"), { label: "Native" });
  fake = fakeHarness("claude-code", {
    workspace: {
      diffs: false,
      findFiles: false,
      uploads: false,
      skills: false,
      browse: false,
      worktrees: false,
      requiresCwd: true,
    },
    settings: {
      modelSwitch: false,
      effortLevels: [],
      permissionModes: ["default", "acceptEdits"],
      defaultPermissionMode: "acceptEdits",
    },
  });
  setCodeHub(
    createCodeHub({
      instances: [fake, native],
    }),
  );
  fixture = await seedProject("pi");
  await db.insert(bots).values([
    { name: "Coder", modelId: TEST_MODEL, conversationId: "101" },
    { name: "Other", modelId: TEST_MODEL, conversationId: "202" },
  ]);
});

const ok = <T extends object>(value: T | { error: string }): T => {
  if ("error" in value) throw new Error(value.error);
  return value;
};

describe("code hand-off store", () => {
  it("starts a task in the only project on its own branch, once per tool task, as a bot run", async () => {
    const first = ok(
      await codeStore.start({
        conversationId: 101,
        idempotencyKey: "task-1",
        brief: "fix the login test",
      }),
    );
    const replay = await codeStore.start({
      conversationId: 101,
      idempotencyKey: "task-1",
      brief: "fix the login test",
    });
    expect(replay).toMatchObject({ task: first.task, branch: "ta/fix-login-test" });
    expect(threadRef(first.task)).toEqual({ instanceId: "pi", nativeId: "t1" });
    expect(first).toMatchObject({
      worker: "Native",
      repo: "acme/web",
      branch: "ta/fix-login-test",
      pullRequest: null,
      url: `/code/t/${first.task}`,
    });
    const [thread] = await db.select().from(codeThreads).where(eq(codeThreads.id, first.task));
    expect(thread).toMatchObject({ projectId: fixture.project.id, branch: "ta/fix-login-test" });
    expect(native.created).toEqual([expect.objectContaining({ cwd: thread!.worktree })]);
    expect((await runsOf(first.task)).map((run) => run.trigger)).toEqual(["bot"]);
    expect(await isFollowed(first.task)).toBe(true);
    expect((await codeStore.list(101)).map((h) => h.task)).toEqual([first.task]);
    expect(await codeStore.workers()).toEqual([
      { id: "claude-code", label: "Fake", isDefault: false },
      { id: "pi", label: "Native", isDefault: true },
    ]);
  });

  it("starts on a named worker in its default permission mode", async () => {
    const started = ok(
      await codeStore.start({
        conversationId: 101,
        idempotencyKey: "task-3",
        brief: "t",
        worker: "claude-code",
      }),
    );
    expect(threadRef(started.task)).toEqual({ instanceId: "claude-code", nativeId: "t1" });
    expect(started.worker).toBe("Fake");
    expect(fake.created[0]).toMatchObject({ permissionMode: "acceptEdits" });
    expect(
      await codeStore.start({
        conversationId: 101,
        idempotencyKey: "task-4",
        brief: "t",
        worker: "nope",
      }),
    ).toEqual({ error: 'No worker "nope". Available: claude-code, pi.' });
  });

  it("skips a worker that is not set up, and says why when it is named", async () => {
    native.status = () => ({ state: "disabled", detail: "Add a sandbox." });
    expect(await codeStore.workers()).toEqual([
      { id: "claude-code", label: "Fake", isDefault: true },
    ]);
    expect(
      await codeStore.start({
        conversationId: 101,
        idempotencyKey: "off-1",
        brief: "t",
        worker: "pi",
      }),
    ).toEqual({ error: "Native is not set up: Add a sandbox." });
    const started = ok(
      await codeStore.start({ conversationId: 101, idempotencyKey: "off-2", brief: "t" }),
    );
    expect(threadRef(started.task)).toEqual({ instanceId: "claude-code", nativeId: "t1" });
    expect(native.created).toEqual([]);
  });

  it("keeps the project's default model for the project's own harness", async () => {
    await db
      .update(codeProjects)
      .set({ defaultModel: "native-opus" })
      .where(eq(codeProjects.id, fixture.project.id));
    ok(
      await codeStore.start({
        conversationId: 101,
        idempotencyKey: "model-1",
        brief: "t",
        worker: "claude-code",
      }),
    );
    expect(fake.created[0]).not.toHaveProperty("model", "native-opus");
  });

  it("asks which project when there are several, and uses the one this chat used last", async () => {
    await db.insert(codeProjects).values({
      ...fixture.project,
      id: "p-api",
      name: "api",
      repoName: "api",
      checkoutPath: `${fixture.project.checkoutPath}-api`,
    });
    const start = (key: string, project?: string, conversationId = 101) =>
      codeStore.start({
        conversationId,
        idempotencyKey: key,
        brief: "tidy the readme",
        ...(project ? { project } : {}),
      });
    expect(await start("which-1")).toEqual({ error: "Say which project: web, api." });
    expect(await start("which-2", "docs")).toEqual({
      error: 'No project "docs". Projects: web, api. Pass owner/name to add a repository.',
    });
    expect(ok(await start("which-3", "ACME/web"))).toMatchObject({ repo: "acme/web" });
    expect(ok(await start("which-4", "https://github.com/acme/web"))).toMatchObject({
      repo: "acme/web",
    });
    expect(await codeStore.projects()).toEqual([
      { name: "web", repo: "acme/web" },
      { name: "api", repo: "acme/api" },
    ]);

    expect(ok(await start("which-5"))).toMatchObject({ repo: "acme/web" });
    expect(await start("which-6", undefined, 202)).toEqual({
      error: "Say which project: web, api.",
    });
  });

  it("asks for a repository when there is no project, and adds one named as owner/name", async () => {
    await db.delete(codeProjects);
    const start = (key: string, project?: string) =>
      codeStore.start({
        conversationId: 101,
        idempotencyKey: key,
        brief: "tidy the readme",
        ...(project ? { project } : {}),
      });
    expect(await start("none-1")).toEqual({
      error: "There is no project yet. Pass project as owner/name to add the repository.",
    });
    expect(await start("none-2", "web")).toEqual({
      error: 'No project "web". Projects: none. Pass owner/name to add a repository.',
    });
    expect(ok(await start("none-3", "acme/docs"))).toMatchObject({
      repo: "acme/docs",
      branch: "ta/tidy-readme",
    });
    expect(await codeStore.projects()).toEqual([{ name: "docs", repo: "acme/docs" }]);
  });

  it("adopts an existing thread on send, and re-arms a finished hand-off on follow-up", async () => {
    const outcome = native.outcome.bind(native);
    native.outcome = async (nativeId) => {
      if (nativeId === "cMissing") throw new HarnessError(404, "No such conversation");
      return outcome(nativeId);
    };
    native.outcomes.set("cExisting", { ...(await outcome("cExisting")), title: "old-work" });
    expect(
      await codeStore.send({
        conversationId: 202,
        idempotencyKey: "send-1",
        task: "pi:cMissing",
        message: "x",
      }),
    ).toEqual({ error: "There is no such task. Use code_list." });
    expect(
      await codeStore.send({
        conversationId: 202,
        idempotencyKey: "send-2",
        task: "pi:cExisting",
        message: "continue",
      }),
    ).toEqual({ status: "accepted", task: "pi:cExisting" });
    expect((await runsOf(threadKey("pi", "cExisting"))).map((run) => run.trigger)).toEqual(["bot"]);
    expect(await codeStore.list(202)).toEqual([
      {
        task: "pi:cExisting",
        worker: "Native",
        title: "old-work",
        repo: null,
        branch: null,
        state: "working",
        pullRequest: null,
        url: "/code/t/pi%3AcExisting",
      },
    ]);
    expect(await codeStore.list(101)).toEqual([]);

    const handoff = ok(
      await codeStore.start({ conversationId: 101, idempotencyKey: "task-5", brief: "t" }),
    );
    const [row] = await db
      .select()
      .from(codeHandoffs)
      .where(eq(codeHandoffs.threadId, handoff.task));
    expect(await finishHandoffOnce(row!.id)).toBe(true);
    expect(await finishHandoffOnce(row!.id)).toBe(false);
    expect(
      await codeStore.send({
        conversationId: 101,
        idempotencyKey: "send-3",
        task: handoff.task,
        message: "also logout",
        queue: true,
      }),
    ).toEqual({ status: "queued", task: handoff.task });
    const [after] = await db.select().from(codeHandoffs).where(eq(codeHandoffs.id, row!.id));
    expect(after!.status).toBe("running");
  });

  it("sends to and reads this chat's latest task when none is named", async () => {
    expect(
      await codeStore.send({ conversationId: 101, idempotencyKey: "latest-0", message: "hi" }),
    ).toEqual({ error: "This chat has no task yet. Pass task (see code_list)." });
    expect(await codeStore.read({ conversationId: 101 })).toEqual({
      error: "This chat has no task yet. Pass task (see code_list).",
    });
    const older = ok(
      await codeStore.start({ conversationId: 101, idempotencyKey: "latest-1", brief: "one" }),
    );
    const other = ok(
      await codeStore.start({ conversationId: 202, idempotencyKey: "latest-2", brief: "two" }),
    );
    const newer = ok(
      await codeStore.start({ conversationId: 101, idempotencyKey: "latest-3", brief: "three" }),
    );
    expect([older.task, other.task, newer.task].map((id) => threadRef(id)?.nativeId)).toEqual([
      "t1",
      "t2",
      "t3",
    ]);

    expect(
      await codeStore.send({ conversationId: 101, idempotencyKey: "latest-4", message: "go on" }),
    ).toEqual({ status: "accepted", task: newer.task });
    expect(native.sent).toEqual([{ nativeId: "t3", message: "go on", queue: undefined }]);
    expect(await codeStore.read({ conversationId: 101 })).toMatchObject({
      task: newer.task,
      text: "Done.",
    });
    expect(await codeStore.read({ conversationId: 202 })).toMatchObject({ task: other.task });
    expect(await codeStore.read({ conversationId: 101, task: older.task })).toMatchObject({
      task: older.task,
    });
  });

  it("stops a working task, archives it when asked, and leaves an idle one alone", async () => {
    const interrupted: string[] = [];
    native.interrupt = async (nativeId) => void interrupted.push(nativeId);
    const started = ok(
      await codeStore.start({ conversationId: 101, idempotencyKey: "stop-1", brief: "t" }),
    );
    expect(await codeStore.stop({ conversationId: 101 })).toEqual({
      task: started.task,
      stopped: false,
      archived: false,
    });
    expect(interrupted).toEqual([]);

    native.outcomes.set("t1", { ...(await native.outcome("t1")), working: true });
    expect(await codeStore.stop({ conversationId: 101, task: started.task })).toEqual({
      task: started.task,
      stopped: true,
      archived: false,
    });
    expect(interrupted).toEqual(["t1"]);
    const [kept] = await db.select().from(codeThreads).where(eq(codeThreads.id, started.task));
    expect(kept!.archived).toBe(false);

    expect(await codeStore.stop({ conversationId: 101, archive: true })).toEqual({
      task: started.task,
      stopped: true,
      archived: true,
    });
    expect(interrupted).toEqual(["t1", "t1"]);
    const [row] = await db.select().from(codeThreads).where(eq(codeThreads.id, started.task));
    expect(row).toMatchObject({ archived: true, worktree: null });

    expect(await codeStore.stop({ conversationId: 202, task: started.task })).toEqual({
      error: "There is no such task. Use code_list.",
    });
  });

  it("reads a task with the working tree's changed files", async () => {
    native.diffFiles = async () => [
      { path: "math.js", status: "modified", additions: 4, deletions: 0, isGenerated: false },
    ];
    const handoff = ok(
      await codeStore.start({
        conversationId: 101,
        idempotencyKey: "task-6",
        brief: "t",
      }),
    );
    native.outcomes.set(threadRef(handoff.task)!.nativeId, {
      ...(await native.outcome("t1")),
      working: true,
    });
    const reading = ok(await codeStore.read({ conversationId: 101, task: handoff.task }));
    expect(reading).toMatchObject({
      worker: "Native",
      state: "working",
      repo: "acme/web",
      text: "Done.",
      url: `/code/t/${encodeURIComponent(handoff.task)}`,
    });
    expect(reading.changedFiles).toEqual([
      { path: "math.js", status: "modified", additions: 4, deletions: 0 },
    ]);
  });
});

describe("where a bot's code runs when it names no worker", () => {
  let t3: FakeHarness;

  beforeEach(() => {
    t3 = Object.assign(fakeHarness("t3code"), { label: "T3 Code" });
    setCodeHub(createCodeHub({ instances: [fake, native, t3] }));
  });

  const start = (key: string) =>
    codeStore.start({ conversationId: 101, idempotencyKey: key, brief: "t" });

  it("runs in T3 Code when it is reachable, though the project's default agent is Native", async () => {
    const started = ok(await start("t3-1"));
    expect(threadRef(started.task)).toEqual({ instanceId: "t3code", nativeId: "t1" });
    expect(started.worker).toBe("T3 Code");
    expect(started).not.toHaveProperty("notice");
    expect(native.created).toEqual([]);
    expect((await codeStore.workers()).find((w) => w.isDefault)).toEqual({
      id: "t3code",
      label: "T3 Code",
      isDefault: true,
    });
  });

  it("falls back to Native and says so when T3 Code cannot be reached", async () => {
    t3.status = () => ({ state: "disabled", detail: "Sign in again." });
    const started = ok(await start("t3-2"));
    expect(threadRef(started.task)).toEqual({ instanceId: "pi", nativeId: "t1" });
    expect(started.notice).toBe(
      "T3 Code cannot be reached now (Sign in again.), so this runs on Native here instead. Tell the owner.",
    );
    expect(t3.created).toEqual([]);
  });

  it("runs here when the owner set the task's code to run here", async () => {
    const coder = await db.query.bots.findFirst({ where: eq(bots.name, "Coder") });
    await db
      .insert(tasks)
      .values({ title: "Fix it", botId: coder!.id, conversationId: "101", codeEngine: "here" });
    const started = ok(await start("t3-3"));
    expect(threadRef(started.task)).toEqual({ instanceId: "pi", nativeId: "t1" });
    expect(started).not.toHaveProperty("notice");
    expect(t3.created).toEqual([]);
  });
});

describe("a project chat", () => {
  const LEAD = 303;
  const newConversations = () => native.created as Array<{ message?: string }>;

  beforeEach(async () => {
    await db
      .update(codeProjects)
      .set({ settings: JSON.stringify({ instructions: "Use pnpm. Never touch migrations." }) })
      .where(eq(codeProjects.id, fixture.project.id));
    await db.insert(codeProjects).values({
      ...fixture.project,
      id: "p-api",
      name: "api",
      repoName: "api",
      checkoutPath: `${fixture.project.checkoutPath}-api`,
      settings: "{}",
    });
    await db.insert(bots).values({
      name: "web",
      modelId: TEST_MODEL,
      conversationId: String(LEAD),
      projectId: fixture.project.id,
    });
  });

  it("starts tasks in its own project, with the project's instructions, and refuses others", async () => {
    const started = ok(
      await codeStore.start({ conversationId: LEAD, idempotencyKey: "lead-1", brief: "fix login" }),
    );
    const [thread] = await db.select().from(codeThreads).where(eq(codeThreads.id, started.task));
    expect(thread?.projectId).toBe(fixture.project.id);
    expect(newConversations()[0]?.message).toContain(
      "The owner's instructions for this project:\nUse pnpm. Never touch migrations.\n----- END OF PROJECT INSTRUCTIONS -----\n\nfix login",
    );
    expect(
      await codeStore.start({
        conversationId: LEAD,
        idempotencyKey: "lead-2",
        brief: "tidy",
        project: "api",
      }),
    ).toEqual({ error: "This chat works only in web. Ask the owner to use that project's chat." });
    expect(
      await codeStore.start({ conversationId: 101, idempotencyKey: "plain-1", brief: "tidy" }),
    ).toEqual({ error: "Say which project: web, api." });
  });

  it("gets the coordinator's rules for its project, and a plain bot the hand-off rules", async () => {
    expect(await codeStore.scope(LEAD)).toEqual({
      name: "web",
      repo: "acme/web",
      baseBranch: fixture.project.baseBranch,
      instructions: "Use pnpm. Never touch migrations.",
    });
    expect(await codeStore.scope(101)).toBeUndefined();
    const sections = createCodeToolkit({ store: codeStore }).extension.sections!;
    expect(sections.map((s) => s.key)).toEqual(["code"]);
    const section = sections[0]!;
    const rules = await section.render({ conversationId: LEAD } as never, BACKGROUND_CONTEXT);
    expect(rules).toContain(
      "You coordinate the Code project web (acme/web, base branch main). You never change code yourself",
    );
    expect(rules).toContain(
      "The owner's instructions for this project:\nUse pnpm. Never touch migrations.",
    );
    const plain = await section.render({ conversationId: 101 } as never, BACKGROUND_CONTEXT);
    expect(plain).toContain(
      "Workers: claude-code (Fake), pi (Native, default). Use the default unless the owner names another.\nProjects: web (acme/web), api (acme/api).",
    );
    expect(plain).not.toContain("You coordinate");
  });

  it("lists its project's tasks with their state, and stops or archives only those", async () => {
    const mine = ok(
      await codeStore.start({
        conversationId: LEAD,
        idempotencyKey: "lead-3",
        brief: "fix login",
        worker: "claude-code",
      }),
    );
    await db.insert(codeThreads).values({
      id: "api-thread",
      instanceId: "pi",
      nativeId: "cApi",
      projectId: "p-api",
      branch: "ta/tidy",
    });
    expect(await codeStore.list(LEAD)).toEqual([
      {
        task: mine.task,
        worker: "Fake",
        title: "Fix login",
        repo: "acme/web",
        branch: "ta/fix-login",
        state: "done",
        pullRequest: null,
        url: `/code/t/${mine.task}`,
      },
    ]);
    expect(await codeStore.list(101)).toEqual([]);
    expect(
      await codeStore.stop({ conversationId: LEAD, task: "api-thread", archive: true }),
    ).toEqual({ error: "There is no such task. Use code_list." });
    expect(await codeStore.stop({ conversationId: LEAD, task: mine.task, archive: true })).toEqual({
      task: mine.task,
      stopped: false,
      archived: true,
    });
    const [row] = await db.select().from(codeThreads).where(eq(codeThreads.id, mine.task));
    expect(row).toMatchObject({ archived: true, worktree: null });
    expect(await codeStore.list(LEAD)).toEqual([]);
  });
});

describe("code toolkit", () => {
  it("offers its tools only when a harness is configured", () => {
    const off = createCodeToolkit({ setupHint: "Set SANDBOX_HOST" });
    expect(off.setupHint).toBe("Set SANDBOX_HOST");
    expect(off.extension.tools ?? []).toHaveLength(0);
    const on = createCodeToolkit({ store: codeStore });
    expect(on.id).toBe("code");
    expect((on.extension.tools ?? []).map((t) => t.name)).toEqual([
      "code_start",
      "code_send",
      "code_read",
      "code_list",
      "code_stop",
    ]);
    expect(on.tools.map((t) => [t.name, defaultPermission(t)])).toEqual([
      ["code_start", "allow"],
      ["code_send", "allow"],
      ["code_read", "allow"],
      ["code_list", "allow"],
      ["code_stop", "allow"],
    ]);
    expect(effectivePermission(on.tools[0]!, { code_start: "ask" })).toBe("ask");
  });
});

describe("a hand-off thread's title", () => {
  afterEach(() => installAppForTests({ sideCaller: undefined }));

  it("is a short summary of the task, like a thread the owner starts", async () => {
    installAppForTests({
      sideCaller: { complete: async () => "title: Fix login redirect\nbranch: fix-login" },
    });
    ok(
      await codeStore.start({
        conversationId: 101,
        idempotencyKey: "titled-1",
        worker: "claude-code",
        brief: "The login page redirects to /404 after a password reset. Find out why and fix it.",
      }),
    );
    await eventually(() =>
      expect(fake.renamed).toEqual([{ nativeId: "t1", title: "Fix login redirect" }]),
    );
  });
});
