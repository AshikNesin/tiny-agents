import type { Context as PiContext, JsonObject } from "@earendil-works/pi-ai";
import type { Notification } from "@groot/core/notification/notifier";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { AgentRuntime, ChatToolCall } from "../../../packages/agent/src/index";
import { createCodeToolkit } from "../../../packages/agent/src/toolkits/code";
import { createSandboxToolkit } from "../../../packages/agent/src/toolkits/sandbox";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "../../../packages/agent/src/testing";
import {
  botReleases,
  bots,
  db,
  handoffRuns,
  handoffs,
  routineRuns,
  routines,
  sandboxChecks,
  sandboxRuns,
} from "../../../apps/web/src/server/db";
import { app as appRoot } from "../../../apps/web/src/server/app-root";
import { botChannel } from "../../../apps/web/src/server/api/bots/bots.channel";
import { settleBotReleases } from "../../../apps/web/src/server/api/bots/bot-resources";
import { submitToBot } from "../../../apps/web/src/server/api/bots/bots.conversation";
import { deleteBot } from "../../../apps/web/src/server/api/bots/bots.service";
import { turnLifecycle } from "../../../apps/web/src/server/api/bots/bots.settled";
import { coreOptionDef, saveSetting } from "../../../apps/web/src/server/api/options/options";
import {
  codeStore,
  viewHandoff,
} from "../../../apps/web/src/core-plugins/t3code/server/handoffs.service";
import {
  startSandboxWorker,
  type SandboxWorker,
} from "../../../apps/web/src/core-plugins/t3code/server/handoffs.sandbox";
import {
  deliverHandoffReply,
  startHandoffWatch,
  type HandoffWatch,
} from "../../../apps/web/src/core-plugins/t3code/server/handoffs.watch";
import {
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  seedBot,
  until,
  type SeededBot,
} from "../fixtures";
import { fakeGitHub, type FakeGitHub } from "./fake-github";
import {
  CHECK,
  COMMIT,
  fakeSandbox,
  PREPARE,
  PROBE,
  PULL_CREATE,
  PUSH,
  SETUP,
  shopRepo,
  type FakeSandbox,
} from "./fake-sandbox";

const PR = "https://github.com/acme/shop/pull/7";
const RUN_MARK = "Do not commit, push or open pull requests";

type Reply = ReturnType<typeof fauxAssistantMessage>;
type Turn = (context: PiContext, request?: { signal?: AbortSignal }) => Reply | Promise<Reply>;

let runtime: AgentRuntime;
let sandbox: FakeSandbox;
let github: FakeGitHub;
let chatTurn: Turn;
let runTurn: Turn;
let notes: Notification[] = [];
const stops: Array<() => void> = [];
const workers: SandboxWorker[] = [];

const say = (text: string): Reply => fauxAssistantMessage([fauxText(text)]);
const call = (name: string, args: JsonObject): Reply => ({
  ...fauxAssistantMessage([fauxToolCall(name, args)]),
  stopReason: "toolUse" as const,
});

function lastText(context: PiContext): { role: string; text: string } {
  const last = context.messages.at(-1);
  if (!last) return { role: "none", text: "" };
  const content =
    typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content;
  const text = content.map((block) => ("text" in block ? block.text : "")).join("");
  return { role: last.role, text };
}

const isRun = (context: PiContext) =>
  context.messages.some(
    (message) =>
      message.role === "user" &&
      (typeof message.content === "string"
        ? message.content
        : message.content.map((block) => ("text" in block ? block.text : "")).join("")
      ).includes(RUN_MARK),
  );

const CODE_ARGS = {
  goal: "Fix the cart total\nDiscounts are left out of it.",
  done_when: "the cart tests pass",
  repo: "acme/shop",
};

function codeOnce(args: JsonObject): Turn {
  return (context) => {
    const last = lastText(context);
    if (last.role === "toolResult") return say(`TOOL:${last.text}`);
    if (last.text.startsWith("please code")) return call("code_start", args);
    return say("Noted.");
  };
}

function set(key: string, value: string): void {
  saveSetting(key, coreOptionDef(key)!, value);
}

function worker(options: { workLimitMs?: number; connection?: FakeSandbox } = {}) {
  let watch: HandoffWatch | undefined;
  const made = startSandboxWorker({
    runtime,
    channel: botChannel(runtime),
    connection: () => (options.connection ?? sandbox).connection,
    github: github.reader,
    reported: () => void watch?.tick(),
    ...(options.workLimitMs !== undefined ? { workLimitMs: options.workLimitMs } : {}),
  });
  workers.push(made);
  appRoot().t3code.sandbox = made;
  watch = startHandoffWatch({
    deliver: (owed) => deliverHandoffReply(runtime, owed),
    notify: (note) => void notes.push(note),
    github: github.reader,
    pollMs: 3_600_000,
    recheckMs: 0,
  });
  stops.push(() => watch?.stop());
  stops.push(
    turnLifecycle().start(runtime, {
      listeners: [
        {
          id: "t3code",
          on: { "turn.ended": ({ conversationId }) => made.turnEnded(conversationId) },
        },
      ],
    }),
  );
  return { worker: made, tick: () => watch!.tick() };
}

beforeEach(async () => {
  await resetAppTables();
  notes = [];
  chatTurn = codeOnce(CODE_ARGS);
  runTurn = () => say("Discounts now count in the cart total.");
  runtime = await openAppRuntime({
    respondWith: (context, request) => (isRun(context) ? runTurn : chatTurn)(context, request),
  });
  sandbox = fakeSandbox();
  shopRepo(sandbox, PR);
  github = fakeGitHub();
  github.set(PR, { state: "open", ci: "green" });
  runtime.installCapability(createCodeToolkit({ store: codeStore }));
  runtime.installCapability(
    createSandboxToolkit({ connection: sandbox.connection, setupHint: "none" }),
  );
  appRoot().t3code = { signIns: new Map() };
});

afterEach(async () => {
  for (const stop of stops.splice(0)) stop();
  for (const made of workers.splice(0)) await made.settled();
  appRoot().t3code = { signIns: new Map() };
  for (const key of ["t3codeUrl", "t3codeToken", "t3codeOrchestratorThread"]) set(key, "");
  await closeAppRuntime();
  await resetAppTables();
});

async function toolCalls(conversation: number | string): Promise<ChatToolCall[]> {
  const state = await runtime.readChat(Number(conversation));
  return state.messages.flatMap((message) => message.toolCalls ?? []);
}

async function ask(bot: SeededBot): Promise<void> {
  await submitToBot(bot.id, { requestId: "ask-1", text: "please code the cart fix" }, runtime);
}

async function waitingApproval(bot: SeededBot): Promise<ChatToolCall> {
  return until(async () => {
    const calls = await toolCalls(bot.conversationId);
    return calls.find((one) => one.status === "awaiting_approval");
  }, "code_start to wait for the owner");
}

async function approve(bot: SeededBot): Promise<ChatToolCall> {
  const waiting = await waitingApproval(bot);
  await runtime.decideApproval(Number(bot.conversationId), waiting.taskId!, "approved");
  return waiting;
}

async function onlyHandoff() {
  const rows = await db.select().from(handoffs);
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

async function finalStatus(id: string, tick: () => Promise<void>, status: string) {
  return until(async () => {
    await tick();
    const row = await db.query.handoffs.findFirst({ where: eq(handoffs.id, id) });
    return row?.status === status && row;
  }, `the hand-off to be ${status}`);
}

async function repliesIn(bot: SeededBot): Promise<string[]> {
  const state = await runtime.readChat(Number(bot.conversationId));
  return state.messages
    .filter((message) => message.role === "user" && message.requestId?.startsWith("code-"))
    .map((message) => message.text);
}

async function runConversation(id: string): Promise<number> {
  const row = await until(
    () => db.query.sandboxRuns.findFirst({ where: eq(sandboxRuns.handoffId, id) }),
    "the sandbox run",
  );
  const conversationId = await until(async () => {
    const fresh = await db.query.sandboxRuns.findFirst({
      where: eq(sandboxRuns.handoffId, row.handoffId),
    });
    return fresh?.conversationId;
  }, "the run's conversation");
  return Number(conversationId);
}

describe("routing code_start", () => {
  it("sends the work to the sandbox when T3 Code is not set up, asks once, and says why", async () => {
    const { tick } = worker();
    const bot = await seedBot({ name: "Shop bot" });
    await ask(bot);

    const waiting = await waitingApproval(bot);
    expect(waiting.asking).toBe(
      "code in the sandbox on acme/shop, because T3 Code was not set up: “Fix the cart total”",
    );
    await runtime.decideApproval(Number(bot.conversationId), waiting.taskId!, "approved");
    const started = await until(async () => {
      const done = (await toolCalls(bot.conversationId)).find((one) => one.name === "code_start");
      return done?.status === "done" && done;
    }, "code_start to finish");
    const handoff = await onlyHandoff();
    expect(handoff).toMatchObject({ worker: "sandbox", workerNote: "T3 Code was not set up" });
    expect(started.output).toBe(
      `The sandbox has "Fix the cart total" (${handoff.id}) for acme/shop. Ran in the sandbox: T3 Code was not set up. tiny-agents runs the repository's checks and opens the pull request. The result arrives here as "Reply from the sandbox"; do not poll.`,
    );

    await finalStatus(handoff.id, tick, "done");
    const [reply] = await until(async () => {
      await tick();
      const replies = await repliesIn(bot);
      return replies.length > 0 && replies;
    }, "the reply in the chat");
    expect(reply).toBe(
      [
        `**Reply from the sandbox:** The sandbox finished **Fix the cart total** (${handoff.id}).`,
        "Ran in the sandbox: T3 Code was not set up.",
        `Checked on GitHub:\n- ${PR}: open, CI green, head 4f2a9c1`,
        "The sandbox run's own words: Discounts now count in the cart total.",
        "Checks tiny-agents ran itself:\n- pnpm run verify: passed",
      ].join("\n\n"),
    );
    expect((await viewHandoff(handoff.id)).worker).toBe("sandbox");
    const approvals = (await toolCalls(bot.conversationId)).filter((one) => one.approval);
    expect(approvals.map((one) => [one.name, one.approval])).toEqual([["code_start", "approved"]]);
  }, 30_000);

  it("is refused in an unattended run, which nobody can approve, and starts nothing", async () => {
    worker();
    chatTurn = (context) => {
      const last = lastText(context);
      if (last.role === "toolResult") return say(`TOOL:${last.text}`);
      return call("code_start", { ...CODE_ARGS, where: "sandbox" });
    };
    const bot = await seedBot();
    const [routine] = await db
      .insert(routines)
      .values({
        botId: bot.id,
        name: "Nightly cart fix",
        prompt: "Fix the cart total",
        schedule: { kind: "cron", expr: "0 3 * * *" },
        enabled: true,
      })
      .returning();
    const { conversationId } = await botChannel(runtime).startUnattended({
      botId: bot.id,
      requestId: "routine-1",
      text: "Nightly: fix the cart total",
      guidance: "A routine run.",
      budgetTokens: 100_000,
      created: async (conversation) => {
        await db.insert(routineRuns).values({
          routineId: routine!.id,
          scheduledFor: new Date(),
          status: "running",
          requestId: "routine-1",
          conversationId: String(conversation),
        });
      },
    });

    const said = await until(async () => {
      const state = await runtime.readChat(conversationId);
      const last = state.messages.at(-1);
      return !state.busy && last?.text.startsWith("TOOL:") && last.text;
    }, "the refusal");
    expect(said).toBe(
      "TOOL:code_start needs the owner's approval, and nobody is here to give it: this is a scheduled routine run. It did not run. Finish without it and say what it was for.",
    );
    expect(await db.$count(handoffs)).toBe(0);
    expect(sandbox.calls).toEqual([]);
  }, 30_000);

  it("fails with a clear message when where is sandbox but no sandbox is set up", async () => {
    const bot = await seedBot();
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    await ask(bot);
    const said = await until(async () => {
      const state = await runtime.readChat(Number(bot.conversationId));
      const last = state.messages.at(-1);
      return !state.busy && last?.text.startsWith("TOOL:") && last.text;
    }, "the refusal");
    expect(said).toBe(
      'TOOL:No sandbox is set up, so the sandbox cannot take this. Tell the owner; they set the sandbox host in Settings → Sandbox. Or use where: "t3".',
    );
    expect(await db.$count(handoffs)).toBe(0);
  }, 30_000);
});

describe("a sandbox run", () => {
  it("runs its own exec, read_file, edit_file and write_file without asking, and only in its own conversation", async () => {
    const { tick } = worker();
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    runTurn = (context) => {
      const last = lastText(context);
      if (last.role === "toolResult") return say("Ran the cart tests; discounts now count.");
      return call("exec", { command: "pnpm vitest run cart", intent: "Run the cart tests" });
    };
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const run = await runConversation(handoff.id);
    await finalStatus(handoff.id, tick, "done");

    const exec = (await toolCalls(run)).find((one) => one.name === "exec");
    expect(exec).toMatchObject({ status: "done" });
    expect(exec!.approval).toBeUndefined();
    expect(sandbox.ran(/pnpm vitest run cart/)).toHaveLength(1);
    const own = await db.query.bots.findFirst({ where: eq(bots.id, bot.id) });
    expect(own?.toolPermissions).toBe(bot.toolPermissions);
  }, 30_000);

  it("opens a ready pull request when the check passes, and waits for GitHub's CI before it is done", async () => {
    const { tick } = worker();
    github.set(PR, { state: "open", ci: "pending" });
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");

    const report = await until(async () => {
      const [run] = await db.select().from(handoffRuns);
      return run?.report && JSON.parse(run.report);
    }, "the report");
    expect(report).toEqual({
      status: "done",
      summary: "Discounts now count in the cart total.",
      threads: [],
      pullRequests: [{ url: PR, merged: false }],
      checks: [{ command: "pnpm run verify", passed: true }],
    });
    const [created] = sandbox.ran(PULL_CREATE);
    expect(created!.command).toContain("--title 'Fix the cart total'");
    expect(created!.command).not.toContain("--draft");
    expect(created!.stdin).toContain("Check: `pnpm run verify` passed.");
    expect(sandbox.ran(COMMIT)[0]!.stdin).toBe("Fix the cart total");
    expect(sandbox.ran(PUSH)[0]!.command).toMatch(
      /git push -q -u origin ta\/fix-the-cart-total-[a-z0-9]{6}$/,
    );

    await tick();
    await tick();
    expect((await viewHandoff(handoff.id)).github?.state).toBe("checking");
    expect((await viewHandoff(handoff.id)).status).toBe("running");

    github.set(PR, { state: "open", ci: "green" });
    await finalStatus(handoff.id, tick, "done");
    expect((await viewHandoff(handoff.id)).pullRequests).toMatchObject([
      { url: PR, state: "open", ci: "green" },
    ]);
  }, 30_000);

  it("sends a failing check back twice, then ends failed with the branch pushed as a draft", async () => {
    const { tick } = worker();
    sandbox.on(CHECK, { stdout: "FAIL cart.test.ts > counts discounts\n", exitCode: 1 });
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const run = await runConversation(handoff.id);
    await finalStatus(handoff.id, tick, "failed");

    const state = await runtime.readChat(run);
    const fixes = state.messages.filter((message) => message.requestId?.startsWith("code-fix-"));
    expect(fixes.map((message) => message.text.split("\n")[0])).toEqual([
      expect.stringContaining("and it failed (fix 1 of 2). Its last 200 lines:"),
      expect.stringContaining("and it failed (fix 2 of 2). Its last 200 lines:"),
    ]);
    expect(fixes[0]!.text).toContain("FAIL cart.test.ts > counts discounts");
    expect(sandbox.ran(CHECK)).toHaveLength(3);
    expect(await db.$count(sandboxChecks, eq(sandboxChecks.passed, false))).toBe(3);
    const [created] = sandbox.ran(PULL_CREATE);
    expect(created!.command).toContain("--draft");
    expect(created!.stdin).toContain("FAIL cart.test.ts > counts discounts");
    expect(await viewHandoff(handoff.id)).toMatchObject({
      status: "failed",
      checks: [{ command: "pnpm run verify", passed: false }],
      pullRequests: [{ url: PR }],
    });
  }, 30_000);

  it("fails with the command's last lines when the checkout cannot be prepared", async () => {
    const { tick } = worker();
    sandbox.on(PREPARE, {
      stderr: "fatal: repository 'https://github.com/acme/shop/' not found\n",
      exitCode: 128,
    });
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const failed = await finalStatus(handoff.id, tick, "failed");
    expect(failed.summary).toBe(
      "Preparing the checkout failed (exit 128):\nfatal: repository 'https://github.com/acme/shop/' not found",
    );
    expect(sandbox.ran(SETUP)).toEqual([]);
  }, 30_000);

  it("says the model failed, and names the sandbox, when the run dies before it changes a file", async () => {
    const { tick } = worker();
    runTurn = () =>
      fauxAssistantMessage("", { stopReason: "error", errorMessage: "529 overloaded" });
    sandbox.on(COMMIT, { stdout: "ahead=0\n" });
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const failed = await finalStatus(handoff.id, tick, "failed");
    expect(failed.summary).toBe(
      "It changed no files, so there is no pull request.\n\nThe model failed: 529 overloaded",
    );
    expect(notes.map((note) => note.title)).toEqual([
      "⚠️ The sandbox could not finish Fix the cart total",
    ]);
  }, 30_000);

  it("prepares the same checkout again after a restart cut the first try off, and starts one run", async () => {
    const hung = fakeSandbox();
    shopRepo(hung, PR);
    hung.on(SETUP, () => new Promise(() => undefined));
    worker({ connection: hung });
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    await until(() => hung.ran(SETUP).length === 1, "setup to start");
    stops.splice(0).forEach((stop) => stop());
    workers.splice(0);

    const { tick } = worker();
    await tick();
    await finalStatus(handoff.id, tick, "done");
    const [before] = hung.ran(PREPARE);
    const [after] = sandbox.ran(PREPARE);
    expect(after!.command).toBe(before!.command);
    expect(after!.command).toContain(`run="$HOME/Code/.runs/${handoff.id}"`);
    expect(after!.command).toContain('if [ ! -d "$run" ]; then');
    expect(await db.$count(handoffRuns)).toBe(1);
    expect(await db.$count(sandboxRuns)).toBe(1);
    expect(await db.$count(sandboxChecks)).toBe(1);
    expect(sandbox.ran(PULL_CREATE)).toHaveLength(1);
  }, 30_000);

  it("stops at once: the run's conversation is aborted and nothing is checked or pushed", async () => {
    worker();
    let started = false;
    runTurn = (_context, request) => {
      started = true;
      return new Promise((_resolve, reject) =>
        request?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    };
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const run = await runConversation(handoff.id);
    await until(() => started, "the run to start");

    expect(
      await codeStore.stop({ conversationId: Number(bot.conversationId), task: handoff.id }),
    ).toEqual({
      task: handoff.id,
      stopping: true,
      worker: "sandbox",
    });
    await until(async () => !(await runtime.readChat(run)).busy, "the run to stop");
    for (const made of workers) await made.settled();
    expect((await viewHandoff(handoff.id)).status).toBe("stopped");
    expect(sandbox.ran(PROBE)).toEqual([]);
    expect(sandbox.ran(CHECK)).toEqual([]);
    expect(sandbox.ran(COMMIT)).toEqual([]);
    expect(sandbox.ran(PULL_CREATE)).toEqual([]);
  }, 30_000);

  it("ends with its bot: deleting the bot aborts the run and removes its checkout", async () => {
    worker();
    let started = false;
    runTurn = (_context, request) => {
      started = true;
      return new Promise((_resolve, reject) =>
        request?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    };
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const run = await runConversation(handoff.id);
    await until(() => started, "the run to start");

    await deleteBot(bot.id, runtime);
    await settleBotReleases();

    await until(async () => !(await runtime.readChat(run)).busy, "the run to stop");
    for (const made of workers) await made.settled();
    expect(sandbox.ran(/worktree remove/).map((ran) => ran.command.includes(handoff.id))).toEqual([
      true,
    ]);
    expect(sandbox.ran(COMMIT)).toEqual([]);
    expect(sandbox.ran(PULL_CREATE)).toEqual([]);
    expect(await db.select().from(botReleases)).toEqual([]);
  }, 30_000);

  it("aborts a run past its wall-clock limit and finishes with what is there", async () => {
    const { tick } = worker({ workLimitMs: 0 });
    runTurn = (_context, request) =>
      new Promise((_resolve, reject) =>
        request?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const run = await runConversation(handoff.id);

    const report = await until(async () => {
      await tick();
      const [round] = await db.select().from(handoffRuns);
      return round?.report && JSON.parse(round.report);
    }, "the report");
    expect((await runtime.readChat(run)).busy).toBe(false);
    expect(report).toMatchObject({
      status: "done",
      summary: "Stopped at the 30 minutes limit. (The run wrote no summary.)",
      pullRequests: [{ url: PR, merged: false }],
      checks: [{ command: "pnpm run verify", passed: true }],
    });
    expect(sandbox.ran(CHECK)).toHaveLength(1);
  }, 30_000);

  it("continues the run's conversation on code_send, and runs the finish again", async () => {
    const { tick } = worker();
    chatTurn = codeOnce({ ...CODE_ARGS, where: "sandbox" });
    const bot = await seedBot();
    await ask(bot);
    await approve(bot);
    const handoff = await until(() => db.query.handoffs.findFirst(), "the hand-off");
    const run = await runConversation(handoff.id);
    await finalStatus(handoff.id, tick, "done");

    sandbox.on(/gh pr list/, { stdout: `${PR}\n` });
    expect(
      await codeStore.send({
        conversationId: Number(bot.conversationId),
        idempotencyKey: "follow-1",
        task: handoff.id,
        message: "Also round the total to cents.",
      }),
    ).toEqual({ task: handoff.id, worker: "sandbox" });
    await until(async () => (await db.$count(handoffRuns)) === 2, "the second round");
    await finalStatus(handoff.id, tick, "done");
    await until(async () => {
      const rounds = await db.select().from(handoffRuns);
      return rounds.every((round) => round.settledAt) && rounds;
    }, "both rounds to settle");

    const state = await runtime.readChat(run);
    const follow = state.messages.find((message) => message.text.includes("Also round the total"));
    expect(follow?.text).toMatch(/^The owner follows up on this work:/);
    expect(sandbox.ran(CHECK)).toHaveLength(2);
    expect(sandbox.ran(PULL_CREATE)).toHaveLength(1);
  }, 30_000);
});

describe("a stop while the repository's checks run", () => {
  async function stoppedDuringChecks() {
    const checks = Promise.withResolvers<void>();
    sandbox.on(CHECK, async () => {
      await checks.promise;
      return { stdout: "ok\n" };
    });
    const { worker: made, tick } = worker();
    const bot = await seedBot({ name: "Shop bot" });
    const conversationId = Number(bot.conversationId);
    const started = await codeStore.start({
      conversationId,
      idempotencyKey: "start-1",
      brief: "Goal: Fix the cart total",
      repo: "acme/shop",
      route: { where: "sandbox", note: null },
    });
    if ("error" in started) throw new Error(started.error);
    const { task } = started;
    await until(async () => sandbox.ran(CHECK).length > 0, "the check to run");
    expect(await codeStore.stop({ conversationId, task })).toMatchObject({ stopping: true });
    return { made, tick, task, conversationId, endChecks: () => checks.resolve() };
  }

  it("commits, pushes and opens nothing once the checks end", async () => {
    const { made, endChecks } = await stoppedDuringChecks();
    endChecks();
    await made.settled();

    expect(sandbox.ran(COMMIT)).toEqual([]);
    expect(sandbox.ran(PUSH)).toEqual([]);
    expect(sandbox.ran(PULL_CREATE)).toEqual([]);
    expect(await onlyHandoff()).toMatchObject({ status: "stopped", pullRequests: "[]" });
  }, 30_000);

  it("works on a follow-up sent before the old checks end", async () => {
    const { made, tick, task, conversationId, endChecks } = await stoppedDuringChecks();
    await codeStore.send({
      conversationId,
      task,
      message: "Also fix the tax",
      idempotencyKey: "send-1",
    });
    endChecks();
    await made.settled();

    expect((await finalStatus(task, tick, "done")).summary).toBe(
      "Discounts now count in the cart total.",
    );
    expect(sandbox.ran(PULL_CREATE)).toHaveLength(1);
  }, 30_000);
});
