import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createNamespaceKv } from "@groot/core/kv";
import { api, createTestApp } from "../../helpers";
import { authToken, eventually, resetAppTables } from "../../fixtures";
import { eq } from "drizzle-orm";
import { codePullRequests, codeThreads, db } from "../../../../apps/web/src/server/db";
import { installAppForTests } from "../../../../apps/web/src/server/app-root";
import { createCodeHub, setCodeHub } from "../../../../apps/web/src/server/api/code/code.hub";
import { threadRef } from "../../../../apps/web/src/server/api/code/code.threads";
import { runsOf } from "../../../../apps/web/src/server/api/code/code.runs";
import { reviewsPlugin } from "../../../../apps/web/src/server/api/reviews/reviews.plugin";
import type { PluginHost } from "../../../../apps/web/src/server/plugins";
import { createWorkspace } from "../../../../apps/web/src/server/api/code/code.workspace";
import type {
  ProjectView,
  ReviewDraft,
  ReviewFile,
  ReviewFileDiff,
} from "../../../../apps/web/src/shared/api/code";
import type { PullReviewView, PullThreadsView } from "../../../../apps/web/src/shared/api/reviews";
import { fakeHarness, type FakeHarness } from "../../code/fake-harness";
import { bareRepo, localExec, sh, type LocalExec } from "../../code/projects/local-exec";
import { fakeGitHub, type FakeGitHub } from "../../code/projects/fake-github";

const token = await authToken("code-reviews@example.com");
const app = createTestApp();

let local: LocalExec;
let bare: string;
let github: FakeGitHub;
let harness: FakeHarness;
let stopReviews: (() => void | Promise<void>) | undefined;

beforeEach(async () => {
  await resetAppTables();
  await createNamespaceKv("CODE_GITHUB").clear();
  await createNamespaceKv("CODE_REVIEWS").clear();
  local = localExec();
  bare = await bareRepo(local);
  github = fakeGitHub(local, bare);
  const ws = createWorkspace({
    exec: local.exec,
    credential: { kind: "token", token: async () => "ghs_test" },
    remoteUrl: () => bare,
  });
  installAppForTests({
    codeGitHub: {
      client: async () => github,
      workspace: async () => ws,
      credential: async () => "token",
      installationFor: async () => 4242,
      appRepositories: async () => [],
      convertManifest: async () => {
        throw new Error("not in these tests");
      },
    },
  });
  harness = fakeHarness("fake", {
    workspace: {
      diffs: false,
      findFiles: false,
      uploads: false,
      skills: false,
      browse: false,
      worktrees: false,
      requiresCwd: true,
    },
  });
  const hub = setCodeHub(createCodeHub({ instances: [harness], listDebounceMs: 5 }))!;
  stopReviews = reviewsPlugin.start!({} as PluginHost)?.stop;
  hub.start();
});

afterEach(async () => {
  await stopReviews?.();
  setCodeHub(undefined);
  installAppForTests({ codeGitHub: undefined, sideCaller: undefined });
  local.cleanup();
});

const call = <T = unknown>(method: string, path: string, json?: unknown) =>
  api<T>(app, `/api/v1/code${path}`, {
    method,
    token,
    ...(json !== undefined ? { json } : {}),
  });

async function newProject(): Promise<ProjectView> {
  const res = await call<ProjectView>("POST", "/projects", {
    repo: "acme/web",
    defaultInstanceId: "fake",
  });
  expect(res.status).toBe(201);
  return res.body.data!;
}

async function forkPull(lines: string[], author = "maria"): Promise<string> {
  const fork = join(local.home, "fork");
  if (!existsSync(fork)) {
    await sh(local, `git clone --quiet ${bare} ${fork}`);
    github.pulls.push({
      number: 7,
      author,
      head: "maria:retry-webhooks",
      base: "main",
      title: "Retry webhooks with backoff",
      body: "Retries failed webhooks.\n<!-- template: describe your change -->",
      draft: false,
      state: "open",
      mergeable: "mergeable",
      checks: [],
      reviews: [],
      threads: [],
      fromFork: true,
      inMergeQueue: false,
      queueRemovals: [],
    });
  }
  await sh(
    local,
    [
      `cd ${fork}`,
      ...lines,
      `git add -A && git commit --quiet -m change`,
      `git push --quiet --force origin HEAD:refs/pull/7/head`,
    ].join(" && "),
  );
  return sh(local, `git -C ${fork} rev-parse HEAD`);
}

const reviewFiles = async (key: string) =>
  (await call<ReviewFile[]>("GET", `/threads/${encodeURIComponent(key)}/review/files`)).body.data!;

describe("PR reviews", () => {
  it("opens someone's PR from a fork at its head, diffed against its base, with no model call", async () => {
    await newProject();
    const head = await forkPull([
      `printf 'export const a = 2;\\n' > src/a.ts`,
      `printf 'export const retry = 3;\\n' > src/retry.ts`,
    ]);

    const res = await call<PullReviewView>("POST", "/reviews", {
      pr: "https://github.com/acme/web/pull/7/files",
    });

    expect(res.status).toBe(201);
    const review = res.body.data!;
    expect(review).toMatchObject({
      repo: "acme/web",
      number: 7,
      title: "Retry webhooks with backoff",
      headRef: "maria:retry-webhooks",
      baseRef: "main",
      headSha: head,
      fromFork: true,
      threadId: null,
    });
    const files = await reviewFiles(review.key);
    expect(files.map((f) => [f.path, f.status, f.additions, f.deletions])).toEqual([
      ["src/a.ts", "modified", 1, 1],
      ["src/retry.ts", "added", 1, 0],
    ]);
    const diff = (
      await call<ReviewFileDiff>(
        "GET",
        `/threads/${encodeURIComponent(review.key)}/review/file?path=src/a.ts`,
      )
    ).body.data!;
    expect(diff).toMatchObject({
      oldContent: "export const a = 1;\n",
      newContent: "export const a = 2;\n",
    });
    expect(harness.created).toEqual([]);
    const list = (await call<PullReviewView[]>("GET", "/reviews")).body.data!;
    expect(list.map((r) => r.id)).toEqual([review.id]);
  });

  it("opening the PR again moves the same review to the PR's new head", async () => {
    await newProject();
    await forkPull([`printf 'one\\n' > src/one.ts`]);
    const first = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body.data!;
    const second = await forkPull([`printf 'two\\n' > src/two.ts`]);

    const again = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body.data!;

    expect(again.id).toBe(first.id);
    expect(again.headSha).toBe(second);
    expect((await reviewFiles(again.key)).map((f) => f.path)).toEqual(["src/one.ts", "src/two.ts"]);
  });

  it("refuses a PR whose repository is not a project, saying how to add it", async () => {
    const res = await call("POST", "/reviews", { pr: "https://github.com/other/repo/pull/3" });

    expect(res.status).toBe(404);
    expect(res.body.error?.message).toBe(
      "other/repo is not a project yet. Add it in Code settings → Projects first.",
    );
  });

  it("starts the agent review with a short PR card and the pending comments, never the diff", async () => {
    await newProject();
    await forkPull([
      `printf 'export const a = 2;\\n' > src/a.ts`,
      `printf '{}\\n' > pnpm-lock.yaml`,
    ]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    const draft = await call<ReviewDraft>(
      "POST",
      `/threads/${encodeURIComponent(review.key)}/review/drafts`,
      { path: "src/a.ts", startLine: 1, endLine: 1, quote: "export const a = 2;", body: "Why 2?" },
    );
    expect(draft.status).toBe(201);

    const asked = await call<{ threadId: string }>("POST", `/reviews/${review.id}/agent-review`);

    expect(asked.status).toBe(200);
    expect(threadRef(asked.body.data!.threadId)).toEqual({ instanceId: "fake", nativeId: "t1" });
    expect(harness.created).toHaveLength(1);
    const start = harness.created[0]!;
    const worktree = join(local.home, "tiny-agents-code/acme--web/reviews/pr-7");
    expect(start.cwd).toBe(worktree);
    const message = start.message as string;
    expect(message).toContain("[Review acme/web#7 · head ");
    expect(message).toContain("Title: Retry webhooks with backoff");
    expect(message).toContain("Description: Retries failed webhooks.\n");
    expect(message).not.toContain("template: describe your change");
    expect(message).toContain("Changed files (2, +2 −1):\nM src/a.ts +1 −1\n");
    expect(message).toContain("Generated files and lockfiles: 1 (not listed)");
    expect(message).not.toContain("pnpm-lock.yaml");
    expect(message).toContain(
      "Review comments (1):\n\n**`src/a.ts:1`**\n```\nexport const a = 2;\n```\nWhy 2?\n\n---\n\n",
    );
    expect(harness.renamed).toEqual([
      { nativeId: "t1", title: "Review #7: Retry webhooks with backoff" },
    ]);
    expect(
      await db.query.codeThreads.findFirst({
        where: eq(codeThreads.id, asked.body.data!.threadId),
      }),
    ).toMatchObject({
      title: "Review #7: Retry webhooks with backoff",
      cwd: worktree,
      followed: true,
    });
    const after = (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!;
    expect(after.threadId).toBe(asked.body.data!.threadId);
    const waiting = (
      await call<ReviewDraft[]>("GET", `/threads/${encodeURIComponent(review.key)}/review/drafts`)
    ).body.data!;
    expect(waiting).toEqual([]);

    expect(
      (await runsOf(asked.body.data!.threadId)).map((run) => [run.trigger, run.workflow]),
    ).toEqual([["workflow", "review_pr"]]);
  });

  it("starts the review assistant in YOLO mode when the harness allows it", async () => {
    const yolo = fakeHarness("fake", {
      settings: {
        modelSwitch: false,
        effortLevels: [],
        permissionModes: ["default", "bypassPermissions"],
      },
    });
    setCodeHub(createCodeHub({ instances: [yolo], listDebounceMs: 5 }))!.start();
    await newProject();
    await forkPull([`printf 'x\\n' > src/x.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;

    const asked = await call("POST", `/reviews/${review.id}/agent-review`);

    expect(asked.status).toBe(200);
    expect(yolo.created[0]!.permissionMode).toBe("bypassPermissions");
  });

  it("falls back to ask mode when the harness cannot bypass permissions", async () => {
    const ask = fakeHarness("fake", {
      settings: { modelSwitch: false, effortLevels: [], permissionModes: ["default"] },
    });
    setCodeHub(createCodeHub({ instances: [ask], listDebounceMs: 5 }))!.start();
    await newProject();
    await forkPull([`printf 'x\\n' > src/x.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;

    const asked = await call("POST", `/reviews/${review.id}/agent-review`);

    expect(asked.status).toBe(200);
    expect(ask.created[0]!.permissionMode).toBe("default");
  });

  it("archiving a review removes its worktree and takes it off the list", async () => {
    await newProject();
    await forkPull([`printf 'x\\n' > src/x.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    const worktree = join(local.home, "tiny-agents-code/acme--web/reviews/pr-7");
    expect(existsSync(worktree)).toBe(true);

    const res = await call("POST", `/reviews/${review.id}/archive`);

    expect(res.status).toBe(200);
    expect(existsSync(worktree)).toBe(false);
    expect((await call<PullReviewView[]>("GET", "/reviews")).body.data).toEqual([]);
    const files = await call("GET", `/threads/${encodeURIComponent(review.key)}/review/files`);
    expect(files.status).toBe(404);
    const ask = await call("POST", `/reviews/${review.id}/agent-review`);
    expect([ask.status, ask.body.error?.message]).toEqual([
      404,
      "This review is archived. Open the PR again.",
    ]);
  });
});

describe("reviewing a Code thread's own PR", () => {
  const REVIEW_DIR = () => join(local.home, "tiny-agents-code/acme--web/reviews/pr-8");

  async function threadPull(after: string[] = []) {
    const project = await newProject();
    const res = await call<{ threadId: string }>("POST", "/threads", {
      projectId: project.id,
      message: "Retry webhooks",
    });
    const threadId = res.body.data!.threadId;
    const thread = (await db.query.codeThreads.findFirst({ where: eq(codeThreads.id, threadId) }))!;
    const worktree = thread.worktree!;
    const branch = thread.branch!;
    await sh(
      local,
      [
        `cd ${worktree}`,
        `printf 'export const retry = 3;\\n' > src/retry.ts`,
        `git add -A && git -c user.name=me -c user.email=me@x commit --quiet -m retry`,
        `git push --quiet origin HEAD:refs/heads/${branch} HEAD:refs/pull/8/head`,
        ...after,
      ].join(" && "),
    );
    github.pulls.push({
      number: 8,
      author: "ashik",
      head: branch,
      base: "main",
      title: "Retry webhooks",
      body: "",
      draft: false,
      state: "open",
      mergeable: "mergeable",
      checks: [],
      reviews: [],
      threads: [],
      fromFork: false,
      inMergeQueue: false,
      queueRemovals: [],
    });
    await db.insert(codePullRequests).values({
      threadId,
      projectId: project.id,
      number: 8,
      url: "https://github.com/acme/web/pull/8",
      headRef: branch,
      baseRef: "main",
    });
    const head = await sh(local, `git -C ${bare} rev-parse refs/pull/8/head`);
    return { threadId, worktree, head };
  }

  const open = async () =>
    (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#8" })).body.data!;

  it("shows the thread's worktree when it is at the PR's head, without a checkout of its own", async () => {
    const { threadId, worktree, head } = await threadPull([`printf 'wip\\n' > src/wip.ts`]);

    const review = await open();

    expect(review).toMatchObject({ headSha: head, worktreeThreadId: threadId });
    expect(existsSync(REVIEW_DIR())).toBe(false);
    expect((await reviewFiles(review.key)).map((f) => f.path)).toEqual([
      "src/retry.ts",
      "src/wip.ts",
    ]);
    expect(await sh(local, `git -C ${worktree} status --porcelain`)).toBe("?? src/wip.ts");
  });

  it("never removes the thread's work when the review is closed", async () => {
    const { worktree } = await threadPull([`printf 'wip\\n' > src/wip.ts`]);
    const review = await open();

    const archive = await call("POST", `/reviews/${review.id}/archive`);

    expect(archive.status).toBe(200);
    expect(await sh(local, `cat ${worktree}/src/wip.ts`)).toBe("wip");
    expect(await sh(local, `git -C ${bare} rev-parse refs/pull/8/head`)).toBe(
      await sh(local, `git -C ${worktree} rev-parse HEAD`),
    );
  });

  it("checks the PR out on its own when the thread's worktree moved past the PR's head", async () => {
    const { worktree, head } = await threadPull([
      `printf 'export const retry = 5;\\n' > src/retry.ts`,
      `git -c user.name=me -c user.email=me@x commit --quiet -am 'not pushed'`,
    ]);

    const review = await open();

    expect(review).toMatchObject({ headSha: head, worktreeThreadId: null });
    expect(await sh(local, `git -C ${REVIEW_DIR()} rev-parse HEAD`)).toBe(head);
    expect(await sh(local, `git -C ${worktree} log -1 --format=%s`)).toBe("not pushed");
  });

  it("lets go of the thread's worktree when the thread is archived and checks the PR out on its own", async () => {
    const { threadId, head } = await threadPull();
    const review = await open();
    const { archiveCodeThread } =
      await import("../../../../apps/web/src/server/api/code/code.lifecycle");

    await archiveCodeThread(threadId, true);

    expect((await reviewFiles(review.key)).map((f) => f.path)).toEqual(["src/retry.ts"]);
    expect(await sh(local, `git -C ${REVIEW_DIR()} rev-parse HEAD`)).toBe(head);
    const again = await open();
    expect(again).toMatchObject({ id: review.id, worktreeThreadId: null });
    expect(await sh(local, `git -C ${REVIEW_DIR()} rev-parse HEAD`)).toBe(head);
  });
});

describe("submitting a PR review", () => {
  const open = async () =>
    (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body.data!;
  const comments = (id: string) => `/threads/review%3A${id}/review/drafts?target=github`;

  it("has the agent review: its report becomes a brief and findings, and nothing reaches GitHub", async () => {
    await newProject();
    await forkPull([`printf 'export const a = 2;\\n' > src/a.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    expect([review.brief, review.reviewing, review.findings]).toEqual([null, false, []]);

    const asked = await call<{ threadId: string }>("POST", `/reviews/${review.id}/agent-review`);
    expect(asked.status).toBe(200);
    expect(harness.created[0]!.message).toContain("Review this pull request.");
    expect(harness.created[0]!.message).toContain("```review-report");
    const during = (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!;
    expect(during.reviewing).toBe(true);
    expect((await call("POST", `/reviews/${review.id}/agent-review`)).status).toBe(409);

    const report = {
      brief: "Changes a to 2. Tests: 3 passed.",
      findings: [
        {
          severity: "bug",
          title: "a should stay 1",
          body: "Callers assume 1.",
          path: "src/a.ts",
          line: 1,
        },
        { severity: "nit", title: "Name it", body: "Give a a name.", path: "src/a.ts", line: 1 },
      ],
    };
    harness.items.set("t1", [
      { kind: "user", id: "u1", text: "Review this pull request.", attachments: [] },
      {
        kind: "assistant",
        id: "a1",
        text: `Done.\n\n\`\`\`review-report\n${JSON.stringify(report)}\n\`\`\``,
      },
    ]);
    harness.endTurn("t1");
    await eventually(async () => {
      const after = (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!;
      expect([after.reviewing, after.brief]).toEqual([false, "Changes a to 2. Tests: 3 passed."]);
      expect(after.findings.map((f) => [f.severity, f.title, f.state])).toEqual([
        ["bug", "a should stay 1", "open"],
        ["nit", "Name it", "open"],
      ]);
    });
    expect(github.submitted).toEqual([]);
    expect(github.comments).toEqual([]);
  });

  it("starts one agent review when two are asked for at once", async () => {
    await newProject();
    await forkPull([`printf 'export const a = 2;\\n' > src/a.ts`]);
    const review = await open();

    const statuses = await Promise.all([
      call("POST", `/reviews/${review.id}/agent-review`),
      call("POST", `/reviews/${review.id}/agent-review`),
    ]).then((replies) => replies.map((reply) => reply.status).sort());

    expect(statuses).toEqual([200, 409]);
    expect(harness.created).toHaveLength(1);
    expect(harness.sent).toEqual([]);
  });

  it("keeps reviewing when an earlier question's turn ends first", async () => {
    await newProject();
    await forkPull([`printf 'export const a = 2;\\n' > src/a.ts`]);
    const review = await open();
    await call("POST", `/reviews/${review.id}/agent-review`);
    harness.items.set("t1", [
      { kind: "user", id: "u1", text: "What does a do?", attachments: [] },
      { kind: "assistant", id: "a1", text: "It holds a number." },
    ]);
    const read = harness.getThread.bind(harness);
    let readOnce!: () => void;
    const questionRead = new Promise<void>((resolve) => (readOnce = resolve));
    harness.getThread = async (nativeId) => {
      const snapshot = await read(nativeId);
      setTimeout(readOnce, 20);
      return snapshot;
    };
    harness.endTurn("t1");
    await questionRead;
    expect((await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!.reviewing).toBe(
      true,
    );
    const report = { brief: "Looked at a.", findings: [] };
    harness.items.set("t1", [
      { kind: "user", id: "u1", text: "What does a do?", attachments: [] },
      { kind: "assistant", id: "a1", text: "It holds a number." },
      { kind: "user", id: "u2", text: "Review this pull request.", attachments: [] },
      {
        kind: "assistant",
        id: "a2",
        text: `\`\`\`review-report\n${JSON.stringify(report)}\n\`\`\``,
      },
    ]);
    harness.endTurn("t1");

    await eventually(async () => {
      const after = (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!;
      expect([after.reviewing, after.brief]).toEqual([false, "Looked at a."]);
    });
  });

  it("is not left reviewing when the review turn cannot start", async () => {
    await newProject();
    await forkPull([`printf 'export const a = 2;\\n' > src/a.ts`]);
    const review = await open();
    harness.createThread = async () => {
      throw new Error("The harness is down");
    };

    expect((await call("POST", `/reviews/${review.id}/agent-review`)).status).toBe(500);

    expect((await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!.reviewing).toBe(
      false,
    );
  });

  it("reads a report from a turn that ends before the review call returns", async () => {
    await newProject();
    await forkPull([`printf 'export const a = 2;\\n' > src/a.ts`]);
    const review = await open();
    await call("POST", `/reviews/${review.id}/agent-review`);
    harness.items.set("t1", [
      { kind: "user", id: "u1", text: "Review this pull request.", attachments: [] },
      { kind: "assistant", id: "a1", text: "I could not finish." },
    ]);
    harness.endTurn("t1");
    await eventually(async () => {
      expect(
        (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!.reviewing,
      ).toBe(false);
    });
    const report = { brief: "Quick look: fine.", findings: [] };
    harness.send = async (nativeId) => {
      harness.items.set(nativeId, [
        { kind: "user", id: "u2", text: "Review this pull request.", attachments: [] },
        {
          kind: "assistant",
          id: "a2",
          text: `\`\`\`review-report\n${JSON.stringify(report)}\n\`\`\``,
        },
      ]);
      harness.endTurn(nativeId);
      return { status: "accepted" };
    };

    expect((await call("POST", `/reviews/${review.id}/agent-review`)).status).toBe(200);

    await eventually(async () => {
      const after = (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!;
      expect([after.reviewing, after.brief]).toEqual([false, "Quick look: fine."]);
    });
  });

  it("adds a finding to the owner's review as a pending comment, in the owner's words, and dismisses another", async () => {
    await newProject();
    await forkPull([`printf 'export const a = 2;\\n' > src/a.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    await call("POST", `/reviews/${review.id}/agent-review`);
    harness.items.set("t1", [
      {
        kind: "assistant",
        id: "a1",
        text: `\`\`\`review-report\n${JSON.stringify({
          brief: "b",
          findings: [
            { severity: "bug", title: "One", body: "First body.", path: "src/a.ts", line: 1 },
            { severity: "nit", title: "Two", body: "Second body.", path: "src/a.ts", line: 1 },
          ],
        })}\n\`\`\``,
      },
    ]);
    harness.endTurn("t1");
    let findings: PullReviewView["findings"] = [];
    await eventually(async () => {
      findings = (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!.findings;
      expect(findings).toHaveLength(2);
    });

    const added = await call<PullReviewView["findings"]>(
      "POST",
      `/reviews/${review.id}/findings/${findings[0]!.id}`,
      { action: "add", body: "Please keep this at 1." },
    );
    await call("POST", `/reviews/${review.id}/findings/${findings[1]!.id}`, { action: "dismiss" });

    expect(added.body.data!.map((f) => f.state)).toEqual(["added", "open"]);
    expect(github.submitted).toEqual([]);
    const submitted = await call("POST", `/reviews/${review.id}/submit`, {
      event: "REQUEST_CHANGES",
      body: "Two things.",
    });
    expect(submitted.status).toBe(200);
    expect(github.submitted[0]).toMatchObject({
      event: "REQUEST_CHANGES",
      comments: [{ path: "src/a.ts", line: 1, body: "Please keep this at 1." }],
    });
    expect(
      (await call("POST", `/reviews/${review.id}/findings/${findings[1]!.id}`, { action: "add" }))
        .status,
    ).toBe(404);
  });

  it("posts the pending comments with the verdict at the head the owner read, apart from the assistant's", async () => {
    await newProject();
    const head = await forkPull([
      `printf 'export const a = 2;\\nexport const b = 3;\\n' > src/a.ts`,
    ]);
    const review = await open();
    expect(review.mine).toBe(false);
    await call("POST", comments(review.id), {
      path: "src/a.ts",
      startLine: 2,
      endLine: 2,
      body: "Name this",
    });
    await call("POST", comments(review.id), {
      path: "src/a.ts",
      side: "old",
      startLine: 1,
      endLine: 1,
      body: "Why drop 1?",
    });
    await call("POST", `/threads/${encodeURIComponent(review.key)}/review/drafts`, {
      path: "src/a.ts",
      startLine: 1,
      endLine: 2,
      body: "Explain this",
    });

    const res = await call<{ url: string; comments: number }>(
      "POST",
      `/reviews/${review.id}/submit`,
      { event: "REQUEST_CHANGES", body: "Two small things" },
    );

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      url: "https://github.com/acme/web/pull/7#pullrequestreview-1",
      comments: 2,
    });
    expect(github.submitted).toEqual([
      {
        number: 7,
        commitId: head,
        event: "REQUEST_CHANGES",
        body: "Two small things",
        comments: [
          { path: "src/a.ts", side: "RIGHT", line: 2, body: "Name this" },
          { path: "src/a.ts", side: "LEFT", line: 1, body: "Why drop 1?" },
        ],
      },
    ]);
    expect((await call<ReviewDraft[]>("GET", comments(review.id))).body.data).toEqual([]);
    const notReview = await call("GET", "/threads/fake%3At1/review/drafts?target=github");
    expect(notReview.status).toBe(400);
    const typo = await call(
      "GET",
      `/threads/${encodeURIComponent(review.key)}/review/drafts?target=gitub`,
    );
    expect(typo.status).toBe(400);
    const forAgent = (
      await call<ReviewDraft[]>("GET", `/threads/${encodeURIComponent(review.key)}/review/drafts`)
    ).body.data!;
    expect(forAgent.map((d) => d.body)).toEqual(["Explain this"]);
  });

  it("sends a range as its first and last line", async () => {
    await newProject();
    await forkPull([`printf 'a\\nb\\nc\\n' > src/r.ts`]);
    const review = await open();
    await call("POST", comments(review.id), {
      path: "src/r.ts",
      startLine: 1,
      endLine: 3,
      body: "Simplify",
    });

    await call("POST", `/reviews/${review.id}/submit`, { event: "COMMENT" });

    expect(github.submitted[0]?.comments).toEqual([
      { path: "src/r.ts", side: "RIGHT", startLine: 1, line: 3, body: "Simplify" },
    ]);
  });

  it("on the owner's own PR allows only a comment, as GitHub does", async () => {
    await newProject();
    await forkPull([`printf 'x\\n' > src/x.ts`], "ashik");
    const review = await open();
    expect(review.mine).toBe(true);
    await call("POST", comments(review.id), {
      path: "src/x.ts",
      startLine: 1,
      endLine: 1,
      body: "Note to self",
    });

    const approve = await call("POST", `/reviews/${review.id}/submit`, { event: "APPROVE" });

    expect(approve.status).toBe(400);
    expect(approve.body.error?.message).toBe(
      "GitHub does not let you approve or request changes on your own pull request. Submit it as a comment.",
    );
    expect(github.submitted).toEqual([]);
    const comment = await call("POST", `/reviews/${review.id}/submit`, { event: "COMMENT" });
    expect(comment.status).toBe(200);
    expect(github.submitted.map((r) => [r.event, r.comments.length])).toEqual([["COMMENT", 1]]);
  });

  it("refuses an empty comment review and a change request without a summary", async () => {
    await newProject();
    await forkPull([`printf 'x\\n' > src/x.ts`]);
    const review = await open();

    const empty = await call("POST", `/reviews/${review.id}/submit`, { event: "COMMENT" });
    const bare = await call("POST", `/reviews/${review.id}/submit`, {
      event: "REQUEST_CHANGES",
      body: "  ",
    });

    expect([empty.status, empty.body.error?.message]).toEqual([
      400,
      "Add a comment or a summary first.",
    ]);
    expect([bare.status, bare.body.error?.message]).toEqual([
      400,
      "Say what to change: GitHub needs a summary to request changes.",
    ]);
    expect(github.submitted).toEqual([]);
  });
});

describe("the PR's conversations on GitHub", () => {
  it("lists them with their side and lines, and replies and resolves as the owner", async () => {
    await newProject();
    const head = await forkPull([`printf 'x\\n' > src/x.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    github.pull(7).threads.push(
      {
        id: "T_1",
        path: "src/x.ts",
        line: 1,
        startLine: null,
        side: "RIGHT",
        resolved: false,
        outdated: false,
        comments: [
          {
            id: "C_1",
            databaseId: 11,
            author: { login: "carol", type: "user", association: "MEMBER" },
            body: "Why x?",
            createdAt: "2026-11-16T10:00:00Z",
          },
        ],
      },
      {
        id: "T_2",
        path: "src/a.ts",
        line: null,
        side: "LEFT",
        resolved: true,
        outdated: true,
        comments: [],
      },
    );

    const res = await call<PullThreadsView>("GET", `/reviews/${review.id}/threads`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      headSha: head,
      threads: [
        {
          id: "T_1",
          path: "src/x.ts",
          side: "new",
          line: 1,
          startLine: null,
          resolved: false,
          outdated: false,
          comments: [
            {
              id: "C_1",
              author: "carol",
              bot: false,
              body: "Why x?",
              createdAt: "2026-11-16T10:00:00Z",
            },
          ],
        },
        {
          id: "T_2",
          path: "src/a.ts",
          side: "old",
          line: null,
          startLine: null,
          resolved: true,
          outdated: true,
          comments: [],
        },
      ],
    });

    const reply = await call("POST", `/reviews/${review.id}/threads/T_1/reply`, {
      body: "Renamed, thanks",
    });
    const resolve = await call("POST", `/reviews/${review.id}/threads/T_1/resolve`);

    expect([reply.status, resolve.status]).toEqual([200, 200]);
    expect(github.replies).toEqual([{ threadId: "T_1", body: "Renamed, thanks" }]);
    expect(github.resolved).toEqual(["T_1"]);
  });

  it("refuses an empty reply", async () => {
    await newProject();
    await forkPull([`printf 'x\\n' > src/x.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;

    const res = await call("POST", `/reviews/${review.id}/threads/T_1/reply`, { body: " " });

    expect(res.status).toBe(400);
    expect(github.replies).toEqual([]);
  });
});

describe("changes since your review", () => {
  it("diffs the PR from the commit of your last review on GitHub", async () => {
    await newProject();
    const reviewed = await forkPull([`printf 'one\\n' > src/one.ts`]);
    github.pull(7).reviews.push({
      id: "R_1",
      author: { login: "ashik", type: "user", association: "MEMBER" },
      state: "CHANGES_REQUESTED",
      body: "Split it",
      submittedAt: "2026-11-16T08:00:00Z",
      commit: reviewed,
    });
    await forkPull([`printf 'ONE\\n' > src/one.ts`, `printf 'two\\n' > src/two.ts`]);

    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    expect(review.reviewedSha).toBe(reviewed);
    const key = encodeURIComponent(review.key);
    const files = (await call<ReviewFile[]>("GET", `/threads/${key}/review/files?scope=review`))
      .body.data!;
    const diff = (
      await call<ReviewFileDiff>("GET", `/threads/${key}/review/file?path=src/one.ts&scope=review`)
    ).body.data!;

    expect(files.map((f) => [f.path, f.status])).toEqual([
      ["src/one.ts", "modified"],
      ["src/two.ts", "added"],
    ]);
    expect(diff).toMatchObject({ oldContent: "one\n", newContent: "ONE\n" });
    const all = (await call<ReviewFile[]>("GET", `/threads/${key}/review/files`)).body.data!;
    expect(all.find((f) => f.path === "src/one.ts")?.status).toBe("added");
  });

  it("submitting a review makes its commit the one to diff from next", async () => {
    await newProject();
    const head = await forkPull([`printf 'x\\n' > src/x.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    expect(review.reviewedSha).toBeNull();
    const before = await call(
      "GET",
      `/threads/${encodeURIComponent(review.key)}/review/files?scope=review`,
    );
    expect([before.status, before.body.error?.message]).toEqual([
      400,
      "You have not reviewed this pull request yet.",
    ]);

    await call("POST", `/reviews/${review.id}/submit`, { event: "APPROVE" });

    expect(
      (await call<PullReviewView>("GET", `/reviews/${review.id}`)).body.data!.reviewedSha,
    ).toBe(head);
  });
});

describe("changing the PR's code", () => {
  const WORKTREE = () => join(local.home, "tiny-agents-code/acme--web/reviews/pr-7");

  async function reviewWith(edit: string[], over: { maintainerCanModify?: boolean } = {}) {
    await newProject();
    const head = await forkPull([`printf 'one\\ntwo\\nthree\\n' > src/a.ts`]);
    Object.assign(github.pull(7), {
      head: "retry-webhooks",
      maintainerCanModify: true,
      ...over,
    });
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    if (edit.length) await sh(local, [`cd ${WORKTREE()}`, ...edit].join(" && "));
    return { review, head, key: encodeURIComponent(review.key) };
  }

  const yours = async (key: string) =>
    (await call<ReviewFile[]>("GET", `/threads/${key}/review/files?scope=mine`)).body.data!;

  it("shows only your changes on top of the PR's head", async () => {
    const { key } = await reviewWith([`printf 'one\\nTWO\\nthree\\n' > src/a.ts`]);

    expect((await yours(key)).map((f) => [f.path, f.status, f.additions, f.deletions])).toEqual([
      ["src/a.ts", "modified", 1, 1],
    ]);
    const diff = (
      await call<ReviewFileDiff>("GET", `/threads/${key}/review/file?path=src/a.ts&scope=mine`)
    ).body.data!;
    expect(diff).toMatchObject({
      oldContent: "one\ntwo\nthree\n",
      newContent: "one\nTWO\nthree\n",
    });
  });
});

describe("editing a file of the PR in place", () => {
  const WORKTREE = () => join(local.home, "tiny-agents-code/acme--web/reviews/pr-7");

  async function opened() {
    await newProject();
    await forkPull([`printf 'one\\ntwo\\nthree\\n' > src/a.ts`]);
    const review = (await call<PullReviewView>("POST", "/reviews", { pr: "acme/web#7" })).body
      .data!;
    return { review, key: encodeURIComponent(review.key) };
  }

  it("saves the edit in the review's checkout, where Your changes shows it", async () => {
    const { review, key } = await opened();

    const res = await call("PUT", `/threads/${encodeURIComponent(review.key)}/review/file`, {
      path: "src/a.ts",
      original: "one\ntwo\nthree\n",
      content: "one\nTWO\nthree\n",
    });

    expect(res.status).toBe(200);
    expect(await sh(local, `cat ${WORKTREE()}/src/a.ts`)).toBe("one\nTWO\nthree");
    const yours = (await call<ReviewFile[]>("GET", `/threads/${key}/review/files?scope=mine`)).body
      .data!;
    expect(yours.map((f) => [f.path, f.additions, f.deletions])).toEqual([["src/a.ts", 1, 1]]);
  });

  it("refuses when the file changed after you opened it, keeping that change", async () => {
    const { review } = await opened();
    await sh(local, `printf 'one\\nTwo\\nthree\\n' > ${WORKTREE()}/src/a.ts`);

    const res = await call("PUT", `/threads/${encodeURIComponent(review.key)}/review/file`, {
      path: "src/a.ts",
      original: "one\ntwo\nthree\n",
      content: "one\nTWO\nthree\n",
    });

    expect(res.status).toBe(409);
    expect(res.body.error?.message).toBe(
      "src/a.ts changed after you opened it (the agent may have edited it). Open it again to edit.",
    );
    expect(await sh(local, `cat ${WORKTREE()}/src/a.ts`)).toBe("one\nTwo\nthree");
  });

  it("refuses a file that leads outside the checkout, or into git's own files", async () => {
    const { review } = await opened();
    const outside = join(local.home, "outside.txt");
    await sh(local, `printf 'keep\\n' > ${outside} && ln -s ${outside} ${WORKTREE()}/src/link.ts`);

    const results = await Promise.all(
      ["src/link.ts", ".git"].map((path) =>
        call("PUT", `/threads/${encodeURIComponent(review.key)}/review/file`, {
          path,
          original: "keep\n",
          content: "x\n",
        }),
      ),
    );

    expect(results.map((r) => [r.status, r.body.error?.message])).toEqual([
      [400, "Only a file inside the worktree can be edited here."],
      [400, "Only a file inside the worktree can be edited here."],
    ]);
    expect(await sh(local, `cat ${outside}`)).toBe("keep");
  });
});
