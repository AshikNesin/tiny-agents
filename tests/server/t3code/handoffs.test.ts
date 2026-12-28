import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { Notification } from "@groot/core/notification/notifier";
import type { AgentRuntime } from "../../../packages/agent/src/index";
import { ORCHESTRATOR_OUTPUT_SCHEMA } from "../../../packages/t3code/src/index";
import {
  db,
  handoffRuns,
  handoffs,
  routineRuns,
  routines,
  tasks,
} from "../../../apps/web/src/server/db";
import { app as appRoot } from "../../../apps/web/src/server/app-root";
import { coreOptionDef, saveSetting } from "../../../apps/web/src/server/api/options/options";
import {
  codeStore,
  viewHandoff,
} from "../../../apps/web/src/core-plugins/t3code/server/handoffs.service";
import {
  deliverHandoffReply,
  startHandoffWatch,
  type HandoffWatch,
  type WatchDeps,
} from "../../../apps/web/src/core-plugins/t3code/server/handoffs.watch";
import { requireTask } from "../../../apps/web/src/core-plugins/tasks/server/tasks.service";
import { viewTask } from "../../../apps/web/src/core-plugins/tasks/server/tasks.view";
import type { CodeHandoffData } from "../../../apps/web/src/core-plugins/t3code/contract";
import { api, createTestApp } from "../helpers";
import {
  authToken,
  closeAppRuntime,
  eventually,
  openAppRuntime,
  resetAppTables,
  seedBot,
  TEST_MODEL,
  type SeededBot,
} from "../fixtures";
import { fakeGitHub, type FakeGitHub } from "./fake-github";
import { fakeT3, ORCHESTRATOR, runOf, type FakeT3 } from "./fake-t3";

const PR = "https://github.com/acme/shop/pull/12";

let runtime: AgentRuntime;
let t3: FakeT3;
let github: FakeGitHub;
let notes: Notification[];
const watches: HandoffWatch[] = [];

function set(key: string, value: string): void {
  saveSetting(key, coreOptionDef(key)!, value);
}

beforeEach(async () => {
  await resetAppTables();
  runtime = await openAppRuntime();
  t3 = fakeT3();
  github = fakeGitHub();
  github.set(PR);
  notes = [];
  appRoot().t3code = { signIns: new Map(), fetch: t3.fetch };
  set("t3codeUrl", "https://t3.example.com");
  set("t3codeToken", "bearer-for-tests");
  set("t3codeOrchestratorThread", ORCHESTRATOR);
});

afterEach(async () => {
  for (const watch of watches.splice(0)) watch.stop();
  for (const key of ["t3codeUrl", "t3codeToken", "t3codeOrchestratorThread"]) set(key, "");
  appRoot().t3code = { signIns: new Map() };
  await closeAppRuntime();
  await resetAppTables();
});

const intoChat: WatchDeps["deliver"] = (owed) => deliverHandoffReply(runtime, owed);

function watch(deliver: WatchDeps["deliver"] = intoChat) {
  const started = startHandoffWatch({
    deliver,
    notify: (notification) => void notes.push(notification),
    github: github.reader,
    pollMs: 3_600_000,
    recheckMs: 0,
  });
  watches.push(started);
  return async () => {
    await started.tick();
    await started.tick();
  };
}

async function repliesIn(where: SeededBot | number): Promise<string[]> {
  const ref = typeof where === "number" ? where : Number(where.conversationId);
  const state = await runtime.readChat(ref);
  return state.messages
    .filter((message) => message.role === "user" && message.requestId?.startsWith("code-"))
    .map((message) => message.text);
}

const ok = <T extends object>(value: T | { error: string }): T => {
  if ("error" in value) throw new Error(value.error);
  return value;
};

const startFrom = (ref: SeededBot | number, idempotencyKey: string, repo?: string) =>
  codeStore.start({
    conversationId: typeof ref === "number" ? ref : Number(ref.conversationId),
    idempotencyKey,
    brief: "Goal: Fix the cart total\n\nDone when: the cart tests pass",
    ...(repo ? { repo } : {}),
    route: { where: "t3" },
  });

const rowOf = async (id: string) =>
  (await db.query.handoffs.findFirst({ where: eq(handoffs.id, id) }))!;

const result = (requestId: string, more: Record<string, unknown> = {}) => ({
  requestId,
  status: "done",
  summary: "Discounts now count in the cart total.",
  threads: [{ link: "[Fix cart](t3://threads/a1b2)", threadId: "mcp:launch:a1b2" }],
  pullRequests: [{ url: PR, merged: true }],
  checks: [{ command: "pnpm test", passed: true }],
  ...more,
});

const conversation = () => runtime.createConversation({ modelId: TEST_MODEL, systemPrompt: "" });

describe("starting a coding task", () => {
  it("sends one request to the orchestrator thread with no project, branch or GitHub, and records who asked", async () => {
    const bot = await seedBot({ name: "Shop bot" });
    const started = ok(await startFrom(bot, "k1", "acme/shop"));

    expect(started).toEqual({
      task: started.task,
      title: "Fix the cart total",
      repo: "acme/shop",
      state: "working",
      summary: null,
      question: null,
      threads: [],
      pullRequests: [],
      worker: "t3",
      note: null,
    });
    expect(t3.calls()).toEqual([
      {
        name: "t3_thread_send",
        arguments: {
          threadId: ORCHESTRATOR,
          mode: "queue",
          clientRequestId: started.task,
          outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA,
          message:
            `[tiny-agents request ${started.task}]\n` +
            "tiny-agents hands you this coding request. Orchestrate it as you normally do: you choose the project, branch, PR and merge, and pick or launch the threads that do the work. tiny-agents opens no pull request and touches no repository.\n" +
            "\n" +
            "Asked by: Shop bot (a tiny-agents bot)\n" +
            "Repository: acme/shop\n" +
            `Return the result through this message's structured output (t3_submit_output), with requestId "${started.task}". You may submit it in a later turn, after your delegates finish. Use status "needs_user" with a question when only the owner can decide, "failed" when the work cannot be done, list every thread and pull request you used, and the checks you ran. tiny-agents reads each pull request's state and CI from GitHub.\n` +
            "\n" +
            "Request:\n" +
            "Goal: Fix the cart total\n\nDone when: the cart tests pass",
        },
      },
    ]);
    expect(await rowOf(started.task)).toMatchObject({
      botId: bot.id,
      conversationId: bot.conversationId,
      status: "running",
      repo: "acme/shop",
    });
    expect(await db.select().from(handoffRuns)).toMatchObject([
      { handoffId: started.task, threadId: ORCHESTRATOR, runId: runOf(1), settledAt: null },
    ]);
  });

  it("starts with no repository at all", async () => {
    const bot = await seedBot();
    const started = ok(await startFrom(bot, "k1"));
    expect(started.repo).toBeNull();
    expect(t3.queued[0]!.message).not.toContain("Repository:");
  });

  it("makes one request however often the same start is replayed", async () => {
    const bot = await seedBot();
    const [first, replay] = await Promise.all([startFrom(bot, "k1"), startFrom(bot, "k1")]);
    const later = await startFrom(bot, "k1");
    expect(ok(replay).task).toBe(ok(first).task);
    expect(ok(later).task).toBe(ok(first).task);
    expect(t3.queued).toHaveLength(1);
    expect(await db.$count(handoffs)).toBe(1);
    expect(await db.$count(handoffRuns)).toBe(1);
  });

  it("sends a start a restart cut off under the same request id, so T3 Code takes it once", async () => {
    const bot = await seedBot();
    const [cutOff] = await db
      .insert(handoffs)
      .values({
        botId: bot.id,
        conversationId: bot.conversationId,
        idempotencyKey: "k1",
        title: "Fix the cart total",
        brief: "Fix the cart total",
        status: "starting",
      })
      .returning();

    const resumed = ok(await startFrom(bot, "k1"));
    expect(resumed).toMatchObject({ task: cutOff!.id, state: "working" });
    expect(t3.queued.map((send) => send.clientRequestId)).toEqual([cutOff!.id]);
  });

  it("fails with words the bot can relay when T3 Code has no orchestrator thread, and never calls it", async () => {
    set("t3codeOrchestratorThread", "");
    const bot = await seedBot();
    const failed = await startFrom(bot, "k1");
    expect(failed).toEqual({
      error:
        "T3 Code is offline or not set up, and the sandbox could not take this coding task instead (it needs a sandbox and repo as owner/name), so it was not started. T3 Code has no orchestrator thread to hand work to. Add its thread id in Settings → Use from other apps. Tell the owner. tiny-agents sends it once T3 Code answers again, so do not start it again.",
    });
    expect(await startFrom(bot, "k1")).toEqual(failed);
    expect(t3.sent).toEqual([]);
    expect(await db.select({ status: handoffs.status }).from(handoffs)).toEqual([
      { status: "unsent" },
    ]);
  });

  it("fails the same way when T3 Code is not set up, cannot be reached or refuses the sign-in", async () => {
    const bot = await seedBot();
    set("t3codeToken", "");
    expect(await startFrom(bot, "k1")).toEqual({
      error:
        "T3 Code is offline or not set up, and the sandbox could not take this coding task instead (it needs a sandbox and repo as owner/name), so it was not started. T3 Code is not set up: it needs its server URL and a sign-in. Add both in Settings → Use from other apps. Tell the owner. tiny-agents sends it once T3 Code answers again, so do not start it again.",
    });

    set("t3codeToken", "bearer-for-tests");
    t3.state.unreachable = true;
    expect(await startFrom(bot, "k2")).toEqual({
      error:
        "T3 Code is offline or not set up, and the sandbox could not take this coding task instead (it needs a sandbox and repo as owner/name), so it was not started. Could not reach T3 Code at https://t3.example.com/mcp (TypeError: fetch failed). Check that the server is running and the URL in Settings → Use from other apps is right. Tell the owner. tiny-agents sends it once T3 Code answers again, so do not start it again.",
    });

    t3.state.unreachable = false;
    t3.state.bearer = "another-bearer";
    expect(await startFrom(bot, "k3")).toEqual({
      error:
        "T3 Code is offline or not set up, and the sandbox could not take this coding task instead (it needs a sandbox and repo as owner/name), so it was not started. T3 Code refused the token (HTTP 401): it is wrong, expired or revoked. Sign in again from Settings → Use from other apps. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine. Tell the owner. tiny-agents sends it once T3 Code answers again, so do not start it again.",
    });
    expect(t3.queued).toEqual([]);
  });

  it("shows a task whose code never reached T3 Code as waiting for it, asking nothing while it is sent again", async () => {
    const bot = await seedBot();
    const thread = await conversation();
    const [task] = await db
      .insert(tasks)
      .values({ title: "Fix the cart", botId: bot.id, conversationId: String(thread) })
      .returning();
    const state = async () => {
      const view = await viewTask(await requireTask(task!.id), runtime);
      return [view.phase, view.ask, view.code.map((handoff) => handoff.status)];
    };

    t3.state.unreachable = true;
    await startFrom(thread, "k1");
    expect(await state()).toEqual(["waiting", null, ["unsent"]]);
    await db.update(handoffs).set({ createdAt: new Date(Date.now() - 60_000) });

    t3.state.unreachable = false;
    ok(await startFrom(thread, "k2"));
    expect(await state()).toEqual(["running", null, ["unsent", "running"]]);
  });
});

describe("a coding task's result", () => {
  it("comes back to the chat that asked, once, with the threads and pull requests T3 Code named", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    await turn();
    expect(await repliesIn(bot)).toEqual([]);

    t3.finish(runOf(1), result(task));
    await turn();
    await turn();

    expect(await repliesIn(bot)).toEqual([
      `**Reply from T3 Code:** T3 Code finished **Fix the cart total** (${task}).\n\n` +
        "Checked on GitHub:\n" +
        "- https://github.com/acme/shop/pull/12: merged, CI green, head 4f2a9c1\n\n" +
        "T3 Code's own words: Discounts now count in the cart total.\n\n" +
        "Checks T3 Code says it ran:\n" +
        "- pnpm test: passed\n\n" +
        "- Thread: [Fix cart](t3://threads/a1b2)",
    ]);
    expect(await rowOf(task)).toMatchObject({
      status: "done",
      summary: "Discounts now count in the cart total.",
      question: null,
      threads: '[{"link":"[Fix cart](t3://threads/a1b2)","threadId":"mcp:launch:a1b2"}]',
      pullRequests: '[{"url":"https://github.com/acme/shop/pull/12","merged":true}]',
      checks: '[{"command":"pnpm test","passed":true}]',
    });
    expect(notes).toMatchObject([
      {
        event: "code.update",
        title: "✅ T3 Code finished Fix the cart total",
        message: "Discounts now count in the cart total.",
        path: `/chats/${bot.id}`,
      },
    ]);
    expect(await viewHandoff(task)).toMatchObject({
      status: "done",
      pullRequests: [
        {
          url: PR,
          state: "merged",
          ci: "green",
          headSha: "4f2a9c1e5d7b",
          autoMerge: false,
          claimedMerged: true,
        },
      ],
      checks: [{ command: "pnpm test", passed: true }],
      github: { state: "checked", reason: null },
    });
    expect(github.reads).toEqual([PR]);
  });

  it("marks the task failed when T3 Code says so", async () => {
    const bot = await seedBot();
    const turn = watch();
    const said = ok(await startFrom(bot, "k1"));
    t3.finish(
      runOf(1),
      result(said.task, {
        status: "failed",
        summary: "The repository is gone.",
        threads: [],
        pullRequests: [],
        checks: [],
      }),
    );
    await turn();

    expect(await repliesIn(bot)).toEqual([
      `**Reply from T3 Code:** T3 Code could not finish **Fix the cart total** (${said.task}).\n\nT3 Code's own words: The repository is gone.`,
    ]);
    expect((await rowOf(said.task)).status).toBe("failed");
    expect(notes.map((note) => [note.event, note.title])).toEqual([
      ["code.update", "⚠️ T3 Code could not finish Fix the cart total"],
    ]);
  });

  it("keeps waiting when T3 Code's turn ends with no result, and takes the one a later turn submits", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.end(runOf(1), "completed");
    await turn();
    expect((await rowOf(task)).status).toBe("running");
    expect(await repliesIn(bot)).toEqual([]);

    t3.finish(runOf(1), result(task));
    await turn();
    expect((await rowOf(task)).status).toBe("done");
    expect(await repliesIn(bot)).toHaveLength(1);
  });

  it("asks the owner T3 Code's question, and sends their answer back as a reply to the same request", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(
      runOf(1),
      result(task, {
        status: "needs_user",
        summary: "There are two ways to round.",
        question: "Round the total up or down?",
        pullRequests: [],
      }),
    );
    await turn();

    expect(await rowOf(task)).toMatchObject({
      status: "needs_user",
      question: "Round the total up or down?",
    });
    expect(notes).toMatchObject([
      {
        event: "code.needs_you",
        category: "needs_input",
        title: "✋ T3 Code needs you on Fix the cart total",
        message: "Round the total up or down?",
      },
    ]);
    expect((await repliesIn(bot))[0]).toBe(
      `**Reply from T3 Code:** T3 Code needs the owner's answer on **Fix the cart total** (${task}): Round the total up or down? Ask the owner, then pass their answer on with code_send.\n\n` +
        "T3 Code's own words: There are two ways to round.\n\n" +
        "Checks T3 Code says it ran:\n" +
        "- pnpm test: passed\n\n" +
        "- Thread: [Fix cart](t3://threads/a1b2)",
    );

    const answer = {
      conversationId: Number(bot.conversationId),
      idempotencyKey: "answer-1",
      message: "Round down.",
    };
    expect(await codeStore.send(answer)).toEqual({ task, worker: "t3" });
    expect(await codeStore.send(answer)).toEqual({ task, worker: "t3" });
    expect(t3.queued).toHaveLength(2);
    expect(t3.queued[1]).toEqual({
      threadId: ORCHESTRATOR,
      mode: "queue",
      clientRequestId: `${task}-reply-answer-1`,
      outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA,
      message:
        `[tiny-agents reply ${task}]\n` +
        `The owner answers about the tiny-agents request ${task}.\n` +
        `Return the result through this message's structured output (t3_submit_output), with requestId "${task}". You may submit it in a later turn, after your delegates finish. Use status "needs_user" with a question when only the owner can decide, "failed" when the work cannot be done, list every thread and pull request you used, and the checks you ran. tiny-agents reads each pull request's state and CI from GitHub.\n` +
        "\n" +
        "Round down.",
    });
    expect(await rowOf(task)).toMatchObject({ status: "running", question: null });

    t3.finish(runOf(2), result(task));
    await turn();
    expect((await rowOf(task)).status).toBe("done");
    await eventually(async () => expect(await repliesIn(bot)).toHaveLength(2));
  });

  it("delivers both results when a follow-up is sent while the first run still works", async () => {
    const bot = await seedBot();
    const turn = watch();
    github.set("https://github.com/acme/shop/pull/13", { state: "open" });
    const { task } = ok(await startFrom(bot, "k1"));
    expect(
      await codeStore.send({
        conversationId: Number(bot.conversationId),
        idempotencyKey: "more-1",
        task,
        message: "Also fix the tax line.",
      }),
    ).toEqual({ task, worker: "t3" });

    t3.finish(runOf(1), result(task, { summary: "Cart total fixed." }));
    await turn();
    expect((await rowOf(task)).status).toBe("running");

    t3.finish(
      runOf(2),
      result(task, {
        summary: "Tax line fixed too.",
        threads: [{ link: "[Fix tax](t3://threads/c3d4)", threadId: "mcp:launch:c3d4" }],
        pullRequests: [{ url: "https://github.com/acme/shop/pull/13", merged: false }],
      }),
    );
    await turn();

    await eventually(async () => expect(await repliesIn(bot)).toHaveLength(2));
    const replies = await repliesIn(bot);
    expect(replies[0]).toContain("Cart total fixed.");
    expect(replies[1]).toContain("Tax line fixed too.");
    const row = await rowOf(task);
    expect(row.status).toBe("done");
    expect(row.threads).toBe(
      '[{"link":"[Fix cart](t3://threads/a1b2)","threadId":"mcp:launch:a1b2"},{"link":"[Fix tax](t3://threads/c3d4)","threadId":"mcp:launch:c3d4"}]',
    );
    expect(row.pullRequests).toBe(
      '[{"url":"https://github.com/acme/shop/pull/12","merged":true},{"url":"https://github.com/acme/shop/pull/13","merged":false}]',
    );
  });

  it("keeps a result it could not deliver and tries again until it lands, once", async () => {
    const bot = await seedBot();
    let failures = 2;
    const turn = watch(async (owed) => {
      if (failures-- > 0) throw new Error("the chat is unavailable");
      await intoChat(owed);
    });
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), result(task));
    await turn();
    expect(await repliesIn(bot)).toEqual([]);
    expect((await rowOf(task)).status).toBe("done");

    await turn();
    await turn();
    expect(await repliesIn(bot)).toHaveLength(1);
    expect(notes).toHaveLength(1);
  });

  it("keeps waiting, and loses nothing, while T3 Code cannot be reached", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.state.unreachable = true;
    await turn();
    expect((await rowOf(task)).status).toBe("running");

    t3.state.unreachable = false;
    t3.finish(runOf(1), result(task));
    await turn();
    expect((await rowOf(task)).status).toBe("done");
    expect(await repliesIn(bot)).toHaveLength(1);
  });
});

describe("stopping a coding task", () => {
  it("steers the cancel into the orchestrator's running turn, shows stopping until that turn ends, and drops a later result", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));

    expect(await codeStore.stop({ conversationId: Number(bot.conversationId), task })).toEqual({
      task,
      stopping: true,
      worker: "t3",
    });
    expect(t3.queued).toHaveLength(2);
    expect(t3.queued[1]).toMatchObject({
      threadId: ORCHESTRATOR,
      mode: "steer",
      message:
        `[tiny-agents cancel ${task}]\n` +
        `The owner stopped the tiny-agents request ${task}. Stop the work you started for it and do not open or merge anything more for it. No structured output is needed.`,
    });
    expect(t3.queued[1]).not.toHaveProperty("outputSchema");
    expect((await rowOf(task)).status).toBe("stopping");

    await turn();
    expect((await rowOf(task)).status).toBe("stopping");

    t3.end(runOf(1), "completed");
    await turn();
    expect((await rowOf(task)).status).toBe("stopped");

    t3.finish(runOf(1), result(task));
    await turn();
    expect((await rowOf(task)).status).toBe("stopped");
    expect(await repliesIn(bot)).toEqual([]);
    expect(notes).toEqual([]);

    expect(await codeStore.stop({ conversationId: Number(bot.conversationId), task })).toEqual({
      task,
      stopping: false,
      worker: "t3",
    });
    expect(t3.queued).toHaveLength(2);
  });

  it("queues the cancel when the orchestrator has no running turn to steer", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.end(runOf(1), "completed");

    ok(await codeStore.stop({ conversationId: Number(bot.conversationId), task }));
    expect(t3.queued.map((send) => send.mode)).toEqual(["queue", "queue"]);
    expect(t3.queued[1]!.message).toContain(`[tiny-agents cancel ${task}]`);
    expect((await rowOf(task)).status).toBe("stopping");

    t3.end(runOf(2), "completed");
    await turn();
    expect((await rowOf(task)).status).toBe("stopped");
  });
});

describe("a result is checked against GitHub", () => {
  it("asks the owner when T3 Code says done but CI is red on an open pull request", async () => {
    const bot = await seedBot();
    const turn = watch();
    github.set(PR, { state: "open", ci: "red" });
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), result(task, { pullRequests: [{ url: PR, merged: false }] }));
    await turn();

    expect(await rowOf(task)).toMatchObject({
      status: "needs_user",
      question: "CI is red on https://github.com/acme/shop/pull/12",
      summary: "Discounts now count in the cart total.",
    });
    expect((await repliesIn(bot))[0]).toBe(
      `**Reply from T3 Code:** T3 Code says it finished **Fix the cart total** (${task}), but GitHub disagrees: CI is red on https://github.com/acme/shop/pull/12. Tell the owner; code_send can ask T3 Code to fix it.\n\n` +
        "Checked on GitHub:\n" +
        "- https://github.com/acme/shop/pull/12: open, CI red, head 4f2a9c1\n\n" +
        "T3 Code's own words: Discounts now count in the cart total.\n\n" +
        "Checks T3 Code says it ran:\n" +
        "- pnpm test: passed\n\n" +
        "- Thread: [Fix cart](t3://threads/a1b2)",
    );
    expect(notes).toMatchObject([
      {
        event: "code.needs_you",
        message: "CI is red on [link]",
      },
    ]);
  });

  it("reports done when a merged pull request's CI is red, without asking the owner", async () => {
    const bot = await seedBot();
    const turn = watch();
    github.set(PR, { state: "merged", ci: "red" });
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), result(task));
    await turn();

    expect(await rowOf(task)).toMatchObject({ status: "done", question: null });
    expect(notes).toMatchObject([{ event: "code.update" }]);
    expect((await viewHandoff(task)).pullRequests).toMatchObject([
      { url: PR, state: "merged", ci: "red" },
    ]);
  });

  it("asks the owner when T3 Code says it merged a pull request GitHub shows open", async () => {
    const bot = await seedBot();
    const turn = watch();
    github.set(PR, { state: "open" });
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), result(task));
    await turn();

    expect(await rowOf(task)).toMatchObject({
      status: "needs_user",
      question:
        "it was reported merged, but GitHub shows https://github.com/acme/shop/pull/12 open",
    });
    expect((await viewHandoff(task)).pullRequests).toMatchObject([
      { url: PR, state: "open", claimedMerged: true },
    ]);
  });

  it("waits while CI runs, then reports done with green CI", async () => {
    const bot = await seedBot();
    const turn = watch();
    github.set(PR, { state: "open", ci: "pending", autoMerge: true });
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), result(task));
    await turn();

    expect((await rowOf(task)).status).toBe("running");
    expect((await viewHandoff(task)).github).toMatchObject({ state: "checking" });
    expect(await repliesIn(bot)).toEqual([]);
    const readsOfT3 = t3.calls().filter((call) => call.name === "t3_thread_wait").length;

    await turn();
    expect((await rowOf(task)).status).toBe("running");

    github.set(PR, { state: "merged", ci: "green" });
    await turn();
    expect((await rowOf(task)).status).toBe("done");
    expect((await viewHandoff(task)).github).toMatchObject({ state: "checked" });
    expect((await repliesIn(bot))[0]).toContain(
      "- https://github.com/acme/shop/pull/12: merged, CI green, head 4f2a9c1",
    );
    expect(t3.calls().filter((call) => call.name === "t3_thread_wait")).toHaveLength(readsOfT3);
    expect(github.reads.length).toBeGreaterThanOrEqual(3);
  });

  it("says CI was not checked, and never claims green, when gh cannot read GitHub", async () => {
    const bot = await seedBot();
    const turn = watch();
    github.fail(PR, "gh failed on https://github.com/acme/shop/pull/12: gh auth login required");
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), result(task));
    await turn();

    expect((await rowOf(task)).status).toBe("done");
    expect((await viewHandoff(task)).github).toMatchObject({
      state: "unchecked",
      reason: "gh failed on https://github.com/acme/shop/pull/12: gh auth login required",
    });
    expect((await viewHandoff(task)).pullRequests).toMatchObject([
      { url: PR, state: "unchecked", ci: null },
    ]);
    const reply = (await repliesIn(bot))[0]!;
    expect(reply).toContain(
      "CI not checked: gh failed on https://github.com/acme/shop/pull/12: gh auth login required\n" +
        "- Pull request: https://github.com/acme/shop/pull/12",
    );
    expect(reply).not.toContain("green");
  });
});

describe("the watch never hangs", () => {
  it("settles other runs while one T3 Code read hangs", async () => {
    const bot = await seedBot();
    const turn = watch();
    const stuck = ok(await startFrom(bot, "k1"));
    const quick = ok(await startFrom(bot, "k2"));
    t3.hang(runOf(1));
    t3.finish(runOf(2), result(quick.task));

    const ticking = turn();
    await eventually(async () => expect((await rowOf(quick.task)).status).toBe("done"));
    expect((await rowOf(stuck.task)).status).toBe("running");
    t3.release(runOf(1));
    await ticking;
  });

  it("fails the hand-off, without asking the owner, when T3 Code gives no answer before the run's deadline", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    await turn();
    expect((await rowOf(task)).status).toBe("running");

    await db.update(handoffRuns).set({ createdAt: new Date(Date.now() - 6 * 60 * 60_000 - 1) });
    await turn();

    expect(await rowOf(task)).toMatchObject({
      status: "failed",
      summary: "No answer from T3 Code in 6h.",
      question: null,
    });
    expect(await repliesIn(bot)).toEqual([
      `**Reply from T3 Code:** T3 Code gave no result for **Fix the cart total** (${task}): No answer from T3 Code in 6h. Tell the owner; code_send can ask it again.`,
    ]);
  });

  it("fails the hand-off at the deadline even while T3 Code cannot be reached", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.state.unreachable = true;
    await turn();
    expect((await rowOf(task)).status).toBe("running");

    await db.update(handoffRuns).set({ createdAt: new Date(Date.now() - 6 * 60 * 60_000 - 1) });
    await turn();
    expect(await rowOf(task)).toMatchObject({
      status: "failed",
      summary: "No answer from T3 Code in 6h.",
      question: null,
    });
  });

  it("asks the owner when CI is still pending at the deadline, with the real state", async () => {
    const bot = await seedBot();
    const turn = watch();
    github.set(PR, { state: "open", ci: "pending" });
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), result(task, { pullRequests: [{ url: PR, merged: false }] }));
    await turn();
    expect((await rowOf(task)).status).toBe("running");

    await db.update(handoffRuns).set({ createdAt: new Date(Date.now() - 6 * 60 * 60_000 - 1) });
    await turn();
    expect(await rowOf(task)).toMatchObject({
      status: "needs_user",
      question: "CI is still running on https://github.com/acme/shop/pull/12 after 6h",
    });
  });

  it("sends a task T3 Code missed while it was down once it answers again, under the same id", async () => {
    const bot = await seedBot();
    t3.state.unreachable = true;
    const failed = await startFrom(bot, "k1");
    expect(failed).toHaveProperty("error");
    const [row] = await db.select().from(handoffs);
    expect(row!.status).toBe("unsent");

    const turn = watch();
    await turn();
    expect((await rowOf(row!.id)).status).toBe("unsent");

    t3.state.unreachable = false;
    await turn();
    expect(await rowOf(row!.id)).toMatchObject({ status: "running", summary: null });
    expect(t3.queued.map((send) => send.clientRequestId)).toEqual([row!.id]);

    t3.finish(runOf(1), result(row!.id));
    await turn();
    expect((await rowOf(row!.id)).status).toBe("done");
    expect(await repliesIn(bot)).toHaveLength(1);
  });
});

describe("a hand-off T3 Code never took", () => {
  it("fails once the retry window has passed, tells the owner once, and is not sent later", async () => {
    const bot = await seedBot();
    t3.state.unreachable = true;
    expect(await startFrom(bot, "k1")).toHaveProperty("error");
    const [row] = await db.select().from(handoffs);
    const turn = watch();
    await turn();
    expect((await rowOf(row!.id)).status).toBe("unsent");

    await db.update(handoffs).set({ createdAt: new Date(Date.now() - 6 * 60 * 60_000 - 1) });
    const before = notes.length;
    await turn();
    await turn();

    expect(await rowOf(row!.id)).toMatchObject({
      status: "failed",
      summary:
        "T3 Code could not be reached for 6h, so this was never started. Start it again if it is still wanted.",
    });
    expect(notes.slice(before).map((note) => note.title)).toEqual([
      "⚠️ T3 Code could not finish Fix the cart total",
    ]);

    t3.state.unreachable = false;
    await turn();
    expect((await rowOf(row!.id)).status).toBe("failed");
    expect(t3.queued).toEqual([]);
  });
});

describe("a result goes back to the conversation that asked", () => {
  it("lands in a task's own thread, not the bot's chat, and the notification opens the task", async () => {
    const bot = await seedBot();
    const thread = await conversation();
    const [task] = await db
      .insert(tasks)
      .values({ title: "Fix the cart", botId: bot.id, conversationId: String(thread) })
      .returning();
    const turn = watch();
    const started = ok(await startFrom(thread, "k1"));
    t3.finish(runOf(1), result(started.task));
    await turn();

    expect(await repliesIn(thread)).toHaveLength(1);
    expect((await repliesIn(thread))[0]).toContain("Discounts now count in the cart total.");
    expect(await repliesIn(bot)).toEqual([]);
    expect(notes.map((note) => note.path)).toEqual([`/tasks/${task!.id}`]);
  });

  it("lands in a routine run's conversation, not the bot's chat", async () => {
    const bot = await seedBot();
    const run = await conversation();
    const [routine] = await db
      .insert(routines)
      .values({
        botId: bot.id,
        name: "nightly",
        prompt: "Fix the flaky test.",
        schedule: { kind: "interval", minutes: 60 },
      })
      .returning();
    await db.insert(routineRuns).values({
      routineId: routine!.id,
      scheduledFor: new Date(),
      status: "running",
      requestId: "routine-run-1",
      conversationId: String(run),
    });
    const turn = watch();
    const started = ok(await startFrom(run, "k1"));
    t3.finish(runOf(1), result(started.task));
    await turn();

    expect(await repliesIn(run)).toHaveLength(1);
    expect(await repliesIn(bot)).toEqual([]);
  });
});

describe("dismissing a hand-off that waits for the owner", () => {
  const web = createTestApp();
  const dismiss = async (id: string) =>
    api<CodeHandoffData>(web, `/api/v1/t3code/handoffs/${id}/dismiss`, {
      method: "POST",
      token: await authToken("t3code-owner@example.com", 991_402),
    });
  const asking = (requestId: string, question: string, more: Record<string, unknown> = {}) =>
    result(requestId, {
      status: "needs_user",
      summary: "Which Select?",
      question,
      pullRequests: [],
      ...more,
    });

  it("stays dismissed while T3 Code asks the same question again, and comes back for a new one", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), asking(task, "Which page shows the arrows failing?"));
    await turn();

    const dismissed = await dismiss(task);
    expect(dismissed.status).toBe(200);
    expect(dismissed.body.data).toMatchObject({ status: "needs_user", dismissed: true });
    expect(notes).toHaveLength(1);

    const conversationId = Number(bot.conversationId);
    ok(await codeStore.send({ conversationId, idempotencyKey: "nudge-1", message: "Any news?" }));
    t3.finish(runOf(2), asking(task, "Which page shows the arrows failing?"));
    await turn();
    expect(await viewHandoff(task)).toMatchObject({ status: "needs_user", dismissed: true });
    expect(notes).toHaveLength(1);

    ok(await codeStore.send({ conversationId, idempotencyKey: "nudge-2", message: "Any news?" }));
    t3.finish(runOf(3), asking(task, "Should arrows scroll on press, too?"));
    await turn();
    expect(await viewHandoff(task)).toMatchObject({
      status: "needs_user",
      question: "Should arrows scroll on press, too?",
      dismissed: false,
    });
    expect(notes).toHaveLength(2);
  });

  it("comes back when the same question arrives with a new pull request", async () => {
    const bot = await seedBot();
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.finish(runOf(1), asking(task, "Merge it?"));
    await turn();
    await dismiss(task);

    const other = "https://github.com/acme/shop/pull/13";
    github.set(other, { state: "open" });
    ok(
      await codeStore.send({
        conversationId: Number(bot.conversationId),
        idempotencyKey: "nudge-1",
        message: "Go on.",
      }),
    );
    t3.finish(
      runOf(2),
      asking(task, "Merge it?", { pullRequests: [{ url: other, merged: false }] }),
    );
    await turn();
    expect(await viewHandoff(task)).toMatchObject({ status: "needs_user", dismissed: false });
  });

  it("takes a dismissed hand-off's ask off its task", async () => {
    const bot = await seedBot();
    const turn = watch();
    const ref = await conversation();
    const [row] = await db
      .insert(tasks)
      .values({ title: "Fix Select scroll", botId: bot.id, conversationId: String(ref) })
      .returning();
    const { task } = ok(await startFrom(ref, "k1"));
    t3.finish(runOf(1), asking(task, "Which Select?"));
    await turn();
    expect((await viewTask(await requireTask(row!.id), runtime)).ask).toMatchObject({
      kind: "answer",
      summary: "Which Select?",
    });

    await dismiss(task);
    expect(await viewTask(await requireTask(row!.id), runtime)).toMatchObject({
      phase: "running",
      ask: null,
    });
  });

  it("refuses to dismiss a hand-off that is not waiting for the owner", async () => {
    const bot = await seedBot();
    const { task } = ok(await startFrom(bot, "k1"));
    expect((await dismiss(task)).status).toBe(409);
    expect(await viewHandoff(task)).toMatchObject({ status: "running", dismissed: false });
  });
});

describe("the hand-off routes", () => {
  const web = createTestApp();
  const call = async <T>(path: string, init: { method?: string; json?: unknown } = {}) =>
    api<T>(web, `/api/v1/t3code${path}`, {
      ...init,
      token: await authToken("t3code-owner@example.com", 991_401),
    });

  it("list what bots handed over, send the owner's answer and stop a task", async () => {
    const bot = await seedBot({ name: "Shop bot" });
    const turn = watch();
    const { task } = ok(await startFrom(bot, "k1", "acme/shop"));
    t3.finish(
      runOf(1),
      result(task, { status: "needs_user", summary: "Two ways.", question: "Up or down?" }),
    );
    await turn();

    const listed = await call<CodeHandoffData[]>("/handoffs");
    expect(listed.status).toBe(200);
    expect(listed.body.data).toMatchObject([
      {
        id: task,
        title: "Fix the cart total",
        repo: "acme/shop",
        status: "needs_user",
        question: "Up or down?",
        threads: [{ link: "[Fix cart](t3://threads/a1b2)", threadId: "mcp:launch:a1b2" }],
        pullRequests: [{ url: PR, state: "merged", ci: "green", claimedMerged: true }],
        bot: { id: bot.id, name: "Shop bot" },
        inTask: false,
      },
    ]);

    const answered = await call<CodeHandoffData>(`/handoffs/${task}/reply`, {
      method: "POST",
      json: { text: "Down." },
    });
    expect(answered.status).toBe(200);
    expect(answered.body.data).toMatchObject({ status: "running", question: null });
    expect(t3.queued[1]!.message).toContain(`[tiny-agents reply ${task}]`);
    expect(t3.queued[1]!.message.endsWith("\nDown.")).toBe(true);

    const stopped = await call<CodeHandoffData>(`/handoffs/${task}/stop`, { method: "POST" });
    expect(stopped.body.data).toMatchObject({ status: "stopping" });
    expect(t3.queued[2]!.message).toContain(`[tiny-agents cancel ${task}]`);

    expect((await call("/handoffs/nope")).status).toBe(404);
    expect(
      (await call(`/handoffs/${task}/reply`, { method: "POST", json: { text: " " } })).status,
    ).toBe(400);
  });

  it("answer 424 with the reason when the owner's answer cannot reach T3 Code", async () => {
    const bot = await seedBot();
    const { task } = ok(await startFrom(bot, "k1"));
    t3.state.unreachable = true;
    const answered = await call(`/handoffs/${task}/reply`, {
      method: "POST",
      json: { text: "Down." },
    });
    expect(answered.status).toBe(424);
    expect(JSON.stringify(answered.body)).toContain(
      "T3 Code could not be reached, so the message was not sent.",
    );
    expect((await rowOf(task)).status).toBe("running");
  });
});

describe("a stop while a follow-up is on its way", () => {
  it("stays stopped when the follow-up's run ends later", async () => {
    const arrive = Promise.withResolvers<void>();
    const sent = Promise.withResolvers<void>();
    appRoot().t3code = {
      signIns: new Map(),
      fetch: async (input, init) => {
        if (String(init?.body).includes("Also fix the tax")) {
          sent.resolve();
          await arrive.promise;
        }
        return t3.fetch(input, init);
      },
    };
    const bot = await seedBot();
    const conversationId = Number(bot.conversationId);
    const { task } = ok(await startFrom(bot, "k1", "acme/shop"));
    const tick = watch();

    const sending = codeStore.send({
      conversationId,
      task,
      message: "Also fix the tax",
      idempotencyKey: "k2",
    });
    await sent.promise;
    await codeStore.stop({ conversationId, task });
    arrive.resolve();
    await sending;
    t3.end(runOf(1), "cancelled");
    await tick();
    expect((await rowOf(task)).status).toBe("stopped");

    t3.finish(runOf(2), result(task));
    await tick();
    expect((await rowOf(task)).status).toBe("stopped");
    expect(notes).toEqual([]);
  });
});
