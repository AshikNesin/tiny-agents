import { describe, expect, it } from "vite-plus/test";
import type { WorkerStart } from "@tiny-agents/code/contracts";
import {
  createT3CodeWorker,
  ORCHESTRATOR_OUTPUT_SCHEMA,
} from "../../../../packages/t3code/src/index";
import { fakeServer, ok, refused, type Reply } from "./fake-t3";

const ORCHESTRATOR = "fba9f578-7e92-41b8-89f6-f94863c4230e";
const ORCHESTRATOR_LINK = `https://app.t3.codes/threads/9ed47e88/${ORCHESTRATOR}`;
const RUN = `run:thread:${ORCHESTRATOR}:ordinal:33`;
const PROJECT = "c8bece40-da18-4c2a-b34f-fce5a5735b04";
const OWN_THREAD = "mcp:launch:d4e608c13a420c8a";
const WORK_LINK = "https://app.t3.codes/threads/9ed47e88/mcp%3Alaunch%3Aa1b2";

const START: WorkerStart = {
  key: "5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60",
  binding: PROJECT,
  repo: "acme/shop",
  branch: "tiny/fix-cart",
  baseRef: "main",
  title: "Fix the cart total",
  brief: "The cart total ignores discounts. Fix it.",
  requester: "Shop bot",
};

const REF =
  't3-orchestrator:{"threadId":"fba9f578-7e92-41b8-89f6-f94863c4230e","runId":"run:thread:fba9f578-7e92-41b8-89f6-f94863c4230e:ordinal:33","requestId":"5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60"}';

const SENT = ok({
  threadId: ORCHESTRATOR,
  link: ORCHESTRATOR_LINK,
  messageId: "message:mcp:client:thread-send:1",
  runId: RUN,
  status: "queued",
  delivery: "queued",
});

function workerFor(tools: Record<string, Reply>, orchestratorThread: string | undefined) {
  const server = fakeServer(tools);
  const worker = createT3CodeWorker({
    url: () => "https://t3.example.com",
    token: () => "secret-token",
    orchestratorThread: () => orchestratorThread,
    fetch: server.fetch,
  });
  return { worker, server };
}

const waited = (output?: unknown, extra: Record<string, unknown> = {}) =>
  ok({
    threadId: ORCHESTRATOR,
    runId: RUN,
    status: "completed",
    timedOut: false,
    ...(output === undefined ? {} : { output }),
    ...extra,
  });

const DONE = {
  requestId: START.key,
  status: "done",
  summary: "Discounts now count in the cart total; the cart tests pass.",
  threads: [{ link: WORK_LINK, threadId: "mcp:launch:a1b2" }],
  pullRequests: [{ url: "https://github.com/acme/shop/pull/12", state: "open" }],
};

describe("T3 Code worker in orchestrator mode", () => {
  it("queues one marked, self-contained request on the orchestrator thread with the output schema", async () => {
    const { worker, server } = workerFor({ t3_thread_send: SENT }, ` ${ORCHESTRATOR} `);
    expect(await worker.start(START)).toEqual({ ref: REF, url: ORCHESTRATOR_LINK });
    expect(server.calls()).toEqual([
      {
        name: "t3_thread_send",
        arguments: {
          threadId: ORCHESTRATOR,
          mode: "queue",
          clientRequestId: START.key,
          outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA,
          message: [
            "[tiny-agents request 5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60]",
            "tiny-agents hands you this coding request. Orchestrate it as you normally do: pick or launch the threads that do the work.",
            "",
            "Task: Fix the cart total",
            "Asked by: Shop bot (a tiny-agents bot)",
            "Repository: acme/shop",
            "T3 Code project: c8bece40-da18-4c2a-b34f-fce5a5735b04",
            "Where the code runs: a new worktree of that T3 Code project on the branch tiny/fix-cart, created from main on origin.",
            "Pull request: you own it. Open the pull request for tiny/fix-cart and merge it per the owner's merge rules; tiny-agents opens none. List every pull request in pullRequests with its state.",
            'Return the result through this message\'s structured output (t3_submit_output), with requestId "5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60". You may submit it in a later turn, after your delegates finish. Use status "needs_user" with a question when only the owner can decide, "failed" when the work cannot be done, and list every thread and pull request you used.',
            "",
            "Request:",
            "The cart total ignores discounts. Fix it.",
          ].join("\n"),
        },
      },
    ]);
  });

  it("asks for a small, fixed output schema", () => {
    expect(ORCHESTRATOR_OUTPUT_SCHEMA.required).toEqual([
      "requestId",
      "status",
      "summary",
      "threads",
      "pullRequests",
    ]);
    expect(ORCHESTRATOR_OUTPUT_SCHEMA.properties.status.enum).toEqual([
      "done",
      "failed",
      "needs_user",
    ]);
    expect(Object.keys(ORCHESTRATOR_OUTPUT_SCHEMA.properties)).toEqual([
      "requestId",
      "status",
      "summary",
      "threads",
      "pullRequests",
      "question",
    ]);
  });

  it("keeps waiting while the orchestrator has not returned the output, in short waits", async () => {
    const { worker, server } = workerFor(
      { t3_thread_wait: waited(undefined, { status: "running", timedOut: true }) },
      ORCHESTRATOR,
    );
    expect(await worker.status(REF)).toEqual({ state: "running" });
    expect(server.calls()).toEqual([
      {
        name: "t3_thread_wait",
        arguments: { threadId: ORCHESTRATOR, runId: RUN, untilOutput: true, timeoutMs: 5000 },
      },
    ]);
  });

  it("maps a done output to the result, with its threads and pull requests", async () => {
    const { worker } = workerFor({ t3_thread_wait: waited(DONE) }, ORCHESTRATOR);
    expect(await worker.status(REF)).toEqual({ state: "idle" });
    expect(await worker.result(REF)).toEqual({
      summary: [
        "Discounts now count in the cart total; the cart tests pass.",
        "",
        `- Thread: ${WORK_LINK}`,
        "- Pull request (open): https://github.com/acme/shop/pull/12",
      ].join("\n"),
      pullRequestUrl: "https://github.com/acme/shop/pull/12",
      url: WORK_LINK,
      workerPullRequests: [{ url: "https://github.com/acme/shop/pull/12", state: "open" }],
    });
  });

  it("reads output T3 Code returns as JSON text", async () => {
    const { worker } = workerFor({ t3_thread_wait: waited(JSON.stringify(DONE)) }, ORCHESTRATOR);
    expect(await worker.status(REF)).toEqual({ state: "idle" });
  });

  it("maps a failed output to a failed turn with the reason", async () => {
    const { worker } = workerFor(
      {
        t3_thread_wait: waited({
          requestId: START.key,
          status: "failed",
          summary: "The repo has no cart module.",
          threads: [],
          pullRequests: [],
        }),
      },
      ORCHESTRATOR,
    );
    expect(await worker.status(REF)).toEqual({
      state: "failed",
      note: "The repo has no cart module.",
    });
  });

  it("maps needs_user to needing the owner, with the question", async () => {
    const { worker } = workerFor(
      {
        t3_thread_wait: waited({
          requestId: START.key,
          status: "needs_user",
          summary: "Two discount rules conflict.",
          threads: [],
          pullRequests: [],
          question: "Should coupons stack with member discounts?",
        }),
      },
      ORCHESTRATOR,
    );
    expect(await worker.status(REF)).toEqual({
      state: "needs_input",
      note: "Should coupons stack with member discounts?",
    });
  });

  it("fails the turn when the output does not fit the schema, or the turn ended without one", async () => {
    const bad = workerFor(
      { t3_thread_wait: waited({ requestId: START.key, status: "maybe" }) },
      ORCHESTRATOR,
    );
    expect(await bad.worker.status(REF)).toEqual({
      state: "failed",
      note: "The orchestrator thread returned a result that does not fit the tiny-agents schema.",
    });
    const ended = workerFor(
      { t3_thread_wait: waited(undefined, { status: "interrupted" }) },
      ORCHESTRATOR,
    );
    expect(await ended.worker.status(REF)).toEqual({
      state: "failed",
      note: "The orchestrator thread's turn for this request ended (interrupted) without returning a result.",
    });
  });

  it("sends the owner's answer as a queued, marked reply and tracks its run", async () => {
    const nextRun = `run:thread:${ORCHESTRATOR}:ordinal:40`;
    const { worker, server } = workerFor(
      { t3_thread_send: ok({ threadId: ORCHESTRATOR, runId: nextRun, delivery: "queued" }) },
      ORCHESTRATOR,
    );
    const sent = await worker.send(REF, "Yes, let them stack.", { key: "abc-3", steer: true });
    expect(sent).toEqual({ ref: REF.replace(RUN, nextRun) });
    expect(server.calls()).toEqual([
      {
        name: "t3_thread_send",
        arguments: {
          threadId: ORCHESTRATOR,
          mode: "queue",
          clientRequestId: "abc-3",
          outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA,
          message: [
            "[tiny-agents reply 5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60]",
            "The owner answers about the tiny-agents request 5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60.",
            'Return the result through this message\'s structured output (t3_submit_output), with requestId "5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60". You may submit it in a later turn, after your delegates finish. Use status "needs_user" with a question when only the owner can decide, "failed" when the work cannot be done, and list every thread and pull request you used.',
            "",
            "Yes, let them stack.",
          ].join("\n"),
        },
      },
    ]);
  });

  it("stops by queueing a cancel message, never by interrupting the orchestrator", async () => {
    const { worker, server } = workerFor({ t3_thread_send: SENT }, ORCHESTRATOR);
    await worker.cancel!(REF);
    expect(server.calls()).toEqual([
      {
        name: "t3_thread_send",
        arguments: {
          threadId: ORCHESTRATOR,
          mode: "queue",
          clientRequestId: `${START.key}-cancel-${RUN}`,
          message: [
            "[tiny-agents cancel 5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60]",
            "The owner stopped the tiny-agents request 5d0f2c1e9a7b4e3c8f6a1d2b3c4e5f60. Stop the work you started for it and do not open or merge anything more for it. No structured output is needed.",
          ].join("\n"),
        },
      },
    ]);
    expect(server.calls().map((call) => call?.name)).not.toContain("t3_thread_interrupt");
  });

  it("skips a model switch, which belongs to the orchestrator's threads", async () => {
    const { worker, server } = workerFor({}, ORCHESTRATOR);
    await worker.configure!(REF, { model: "claudeAgent/claude-opus-5-5" });
    expect(server.calls()).toEqual([]);
  });

  it("falls back to its own thread and says so when the orchestrator thread refuses the request", async () => {
    const { worker, server } = workerFor(
      {
        t3_thread_send: refused("thread_not_found", `Thread ${ORCHESTRATOR} was not found.`),
        t3_project_read: ok({ defaultModelSelection: { instanceId: "claudeAgent", model: "x" } }),
        t3_thread_launch: ok({ threadId: OWN_THREAD, link: WORK_LINK }),
      },
      ORCHESTRATOR,
    );
    expect(await worker.start(START)).toEqual({
      ref: OWN_THREAD,
      url: WORK_LINK,
      notice: `The T3 Code orchestrator thread did not take this request (T3 Code could not run t3_thread_send: Thread ${ORCHESTRATOR} was not found. Fix that in T3 Code or in the project's Code settings, then try again.), so it runs in its own T3 Code thread instead. Check the orchestrator thread id in Settings, Projects, Outside workers, T3 Code. Tell the owner.`,
    });
    expect(server.calls().map((call) => call?.name)).toEqual([
      "t3_thread_send",
      "t3_project_read",
      "t3_thread_launch",
    ]);
  });

  it("does not fall back when T3 Code itself cannot be reached", async () => {
    const worker = createT3CodeWorker({
      url: () => "https://t3.example.com",
      token: () => "secret-token",
      orchestratorThread: () => ORCHESTRATOR,
      fetch: (async () => {
        throw new TypeError("fetch failed");
      }) as typeof globalThis.fetch,
    });
    await expect(worker.start(START)).rejects.toThrow("Could not reach T3 Code");
  });

  it("launches its own thread, as before, when the setting is empty", async () => {
    const { worker, server } = workerFor(
      {
        t3_project_read: ok({ defaultModelSelection: { instanceId: "claudeAgent", model: "x" } }),
        t3_thread_launch: ok({ threadId: OWN_THREAD, link: WORK_LINK }),
      },
      "  ",
    );
    expect(await worker.start(START)).toEqual({ ref: OWN_THREAD, url: WORK_LINK });
    expect(server.calls().map((call) => call?.name)).toEqual([
      "t3_project_read",
      "t3_thread_launch",
    ]);
  });
});
