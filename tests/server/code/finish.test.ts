import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import {
  checkBounces,
  finishTurn,
  MAX_CHECK_BOUNCES,
  offerPublisher,
} from "../../../apps/web/src/server/api/code/code.finish";
import {
  createCodeHub,
  setCodeHub,
  type CodeHub,
} from "../../../apps/web/src/server/api/code/code.hub";
import {
  startProjectThread,
  updateProject,
} from "../../../apps/web/src/server/api/code/code.projects";
import { endRun, runsOf } from "../../../apps/web/src/server/api/code/code.runs";
import { sendTurn } from "../../../apps/web/src/server/api/code/code.turns";
import { publishFinished } from "../../../apps/web/src/server/api/pulls/pulls.service";
import type { ProjectSettings } from "../../../apps/web/src/shared/api/code";
import { resetAppTables } from "../fixtures";
import { fakeHarness, type FakeHarness } from "./fake-harness";
import { sh } from "./projects/local-exec";
import { seedProject, type ProjectFixture } from "./projects/project-fixture";

const FAILING = "cat fixed.txt";
const PASSING = "test -f README.md";

let harness: FakeHarness;
let hub: CodeHub;
let fixture: ProjectFixture;
let published: string[];
let stopPublishing: () => void;

beforeEach(async () => {
  await resetAppTables();
  harness = fakeHarness("fake");
  hub = setCodeHub(createCodeHub({ instances: [harness], listDebounceMs: 5 }))!;
  fixture = await seedProject("fake");
  published = [];
  stopPublishing = offerPublisher(async (threadId) => {
    published.push(threadId);
    return { url: "https://github.com/acme/web/pull/7", draft: true };
  });
});

afterEach(async () => {
  stopPublishing();
  setCodeHub(undefined);
  fixture.cleanup();
  await resetAppTables();
});

async function startThread(settings: Partial<ProjectSettings>) {
  const project = await updateProject(fixture.project.id, { settings });
  return startProjectThread(project, harness, { message: "fix login" });
}

const ran = (script: string) =>
  fixture.local.calls.filter((call) => call.command.includes(script)).length;

const triggers = async (threadId: string) =>
  (await runsOf(threadId)).map((run) => [run.trigger, run.workflow]);

describe("checkBounces", () => {
  const check = { trigger: "workflow", workflow: "check" };
  const bot = { trigger: "bot", workflow: null };
  const owner = { trigger: "owner", workflow: null };

  it("counts the check runs at the end of a thread's runs", () => {
    expect(MAX_CHECK_BOUNCES).toBe(2);
    expect(checkBounces([])).toBe(0);
    expect(checkBounces([bot])).toBe(0);
    expect(checkBounces([bot, check])).toBe(1);
    expect(checkBounces([bot, check, check])).toBe(2);
    expect(checkBounces([check, check, check])).toBe(3);
  });

  it("starts again from zero after a run someone else asked for", () => {
    expect(checkBounces([bot, check, check, bot])).toBe(0);
    expect(checkBounces([bot, check, check, owner, check])).toBe(1);
    expect(checkBounces([check, { trigger: "workflow", workflow: "autofix" }])).toBe(0);
    expect(checkBounces([check, { trigger: "bot", workflow: "check" }])).toBe(0);
  });
});

describe("finishTurn, for a thread in a project's worktree", () => {
  it("sends a turn whose check fails back to the worker with the output, twice, then reports", async () => {
    const { threadId, nativeId } = await startThread({ scripts: { check: FAILING } });

    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({ bounced: true });
    expect(await triggers(threadId)).toEqual([["workflow", "check"]]);
    expect(harness.sent).toHaveLength(1);
    expect(harness.sent[0]!.nativeId).toBe(nativeId);
    expect(harness.sent[0]!.message).toContain(
      "The project's check `cat fixed.txt` fails after your last turn. Fix what it reports, run it again, then say what you changed.",
    );
    expect(harness.sent[0]!.message).toContain("cat: fixed.txt: No such file or directory");

    await endRun(threadId, { failed: false });
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({ bounced: true });
    expect(await triggers(threadId)).toEqual([
      ["workflow", "check"],
      ["workflow", "check"],
    ]);
    expect(harness.sent).toHaveLength(2);

    await endRun(threadId, { failed: false });
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: [
        "Check `cat fixed.txt` still fails after 2 fix attempts, so no pull request was opened:\n```\ncat: fixed.txt: No such file or directory\n```",
      ],
    });
    expect(harness.sent).toHaveLength(2);
    expect(await triggers(threadId)).toHaveLength(2);
    expect(published).toEqual([]);
  });

  it("sends a failing check back again after a follow-up someone asked for", async () => {
    const { threadId } = await startThread({ scripts: { check: FAILING } });
    for (let bounce = 0; bounce < 2; bounce += 1) {
      expect(await finishTurn(hub, threadId, { failed: false })).toEqual({ bounced: true });
      await endRun(threadId, { failed: false });
    }
    expect(await finishTurn(hub, threadId, { failed: false })).toMatchObject({ bounced: false });

    await sendTurn(threadId, { message: "try the other fix" }, { trigger: "bot" });
    await endRun(threadId, { failed: false });
    expect(await triggers(threadId)).toEqual([
      ["workflow", "check"],
      ["workflow", "check"],
      ["bot", null],
    ]);
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({ bounced: true });
    expect(harness.sent.map((sent) => sent.message.split("\n")[0])).toEqual([
      "The project's check `cat fixed.txt` fails after your last turn. Fix what it reports, run it again, then say what you changed.",
      "The project's check `cat fixed.txt` fails after your last turn. Fix what it reports, run it again, then say what you changed.",
      "try the other fix",
      "The project's check `cat fixed.txt` fails after your last turn. Fix what it reports, run it again, then say what you changed.",
    ]);
  });

  it("opens the pull request when the check passes, and reports both", async () => {
    const { threadId } = await startThread({ scripts: { check: PASSING } });
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: [
        "Check `test -f README.md` passed.",
        "Draft pull request: https://github.com/acme/web/pull/7",
      ],
    });
    expect(published).toEqual([threadId]);
    expect(harness.sent).toEqual([]);
    expect(await triggers(threadId)).toEqual([]);
  });

  it("opens no pull request when the project turned that off", async () => {
    const { threadId } = await startThread({ scripts: { check: PASSING }, autoPublish: false });
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["Check `test -f README.md` passed."],
    });
    expect(published).toEqual([]);
  });

  it("opens the pull request without a check line when the project has no check", async () => {
    const { threadId } = await startThread({});
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["Draft pull request: https://github.com/acme/web/pull/7"],
    });
  });

  it("says why there is no pull request: no commits, a refusal, or nothing that opens them", async () => {
    const { threadId } = await startThread({});
    stopPublishing();
    stopPublishing = offerPublisher(async () => undefined);
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["No pull request: the branch has no commits of its own yet."],
    });
    stopPublishing();
    stopPublishing = offerPublisher(async () => {
      throw new Error("GitHub refused the pull request: no access");
    });
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["No pull request: GitHub refused the pull request: no access"],
    });
    stopPublishing();
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: ["No pull request: nothing here opens them."],
    });
  });

  it("runs nothing and reports nothing for a turn that failed", async () => {
    const { threadId } = await startThread({ scripts: { check: FAILING } });
    expect(await finishTurn(hub, threadId, { failed: true })).toEqual({
      bounced: false,
      lines: [],
    });
    expect(ran(FAILING)).toBe(0);
    expect(harness.sent).toEqual([]);
    expect(await triggers(threadId)).toEqual([]);
    expect(published).toEqual([]);
  });

  it("reports nothing for a thread outside a project", async () => {
    expect(await finishTurn(hub, "fake:loose", { failed: false })).toEqual({
      bounced: false,
      lines: [],
    });
    expect(published).toEqual([]);
  });

  it("commits, pushes and opens a draft pull request on GitHub with the pulls publisher", async () => {
    stopPublishing();
    stopPublishing = offerPublisher(publishFinished);
    const { threadId, branch, worktree } = await startThread({
      scripts: { check: PASSING },
      draftPulls: true,
    });
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: [
        "Check `test -f README.md` passed.",
        "No pull request: the branch has no commits of its own yet.",
      ],
    });
    expect(fixture.github.pulls).toEqual([]);

    await sh(fixture.local, `printf 'export const b = 2;\\n' > ${worktree}/src/b.ts`);
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: [
        "Check `test -f README.md` passed.",
        "Draft pull request: https://github.com/acme/web/pull/1",
      ],
    });
    expect(fixture.github.pulls).toMatchObject([
      { number: 1, head: branch, base: "main", draft: true },
    ]);
    expect(
      await sh(fixture.local, `git -C ${fixture.bare} diff --name-only main...${branch}`),
    ).toBe("src/b.ts");
  });

  it("commits, pushes and opens a ready-for-review pull request by default", async () => {
    stopPublishing();
    stopPublishing = offerPublisher(publishFinished);
    const { threadId, branch, worktree } = await startThread({ scripts: { check: PASSING } });
    await sh(fixture.local, `printf 'export const b = 3;\\n' > ${worktree}/src/b.ts`);
    expect(await finishTurn(hub, threadId, { failed: false })).toEqual({
      bounced: false,
      lines: [
        "Check `test -f README.md` passed.",
        "Pull request: https://github.com/acme/web/pull/1",
      ],
    });
    expect(fixture.github.pulls).toMatchObject([
      { number: 1, head: branch, base: "main", draft: false },
    ]);
  });
});
