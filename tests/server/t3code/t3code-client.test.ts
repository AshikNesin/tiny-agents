import { describe, expect, it } from "vite-plus/test";
import {
  createT3Code,
  ORCHESTRATOR_OUTPUT_SCHEMA,
  T3NotSetUp,
  T3Offline,
  T3Refused,
  T3SignInNeeded,
} from "../../../packages/t3code/src/index";
import { fakeT3, ORCHESTRATOR, runOf } from "./fake-t3";

function client(
  settings: { url?: string; token?: string; thread?: string; requestTimeoutMs?: number } = {},
) {
  const server = fakeT3();
  const t3 = createT3Code({
    url: () => ("url" in settings ? settings.url : "https://t3.example.com"),
    token: () => ("token" in settings ? settings.token : "bearer-for-tests"),
    orchestratorThread: () => ("thread" in settings ? settings.thread : ` ${ORCHESTRATOR} `),
    fetch: server.fetch,
    ...(settings.requestTimeoutMs ? { requestTimeoutMs: settings.requestTimeoutMs } : {}),
  });
  return { t3, server };
}

const RETURN_NOTE =
  'Return the result through this message\'s structured output (t3_submit_output), with requestId "req1". You may submit it in a later turn, after your delegates finish. Use status "needs_user" with a question when only the owner can decide, "failed" when the work cannot be done, list every thread and pull request you used, and the checks you ran. tiny-agents reads each pull request\'s state and CI from GitHub.';

const DONE = {
  requestId: "req1",
  status: "done",
  summary: "Discounts now count in the cart total.",
  threads: [{ link: "[Fix cart](t3://threads/a1b2)", threadId: "mcp:launch:a1b2" }],
  pullRequests: [{ url: "https://github.com/acme/shop/pull/12", merged: true }],
  checks: [{ command: "pnpm test", passed: true }],
};

describe("the T3 Code client", () => {
  it("queues one marked request on the orchestrator thread, with the output schema, and leaves the project, branch and pull request to T3 Code", async () => {
    const { t3, server } = client();
    expect(
      await t3.start({
        requestId: "req1",
        brief: "The cart total ignores discounts. Fix it.",
        repo: "acme/shop",
        requester: "Shop bot",
      }),
    ).toEqual({
      threadId: ORCHESTRATOR,
      runId: runOf(1),
      link: `https://app.t3.codes/threads/9ed47e88/${ORCHESTRATOR}`,
    });
    expect(server.sent[0]!.url).toBe("https://t3.example.com/mcp");
    expect(server.calls()).toEqual([
      {
        name: "t3_thread_send",
        arguments: {
          threadId: ORCHESTRATOR,
          mode: "queue",
          clientRequestId: "req1",
          outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA,
          message: [
            "[tiny-agents request req1]",
            "tiny-agents hands you this coding request. Orchestrate it as you normally do: you choose the project, branch, PR and merge, and pick or launch the threads that do the work. tiny-agents opens no pull request and touches no repository.",
            "",
            "Asked by: Shop bot (a tiny-agents bot)",
            "Repository: acme/shop",
            RETURN_NOTE,
            "",
            "Request:",
            "The cart total ignores discounts. Fix it.",
          ].join("\n"),
        },
      },
    ]);
  });

  it("names no repository when the bot gave none", async () => {
    const { t3, server } = client();
    await t3.start({ requestId: "req1", brief: "Tidy the readme." });
    expect(server.queued[0]!.message).toBe(
      [
        "[tiny-agents request req1]",
        "tiny-agents hands you this coding request. Orchestrate it as you normally do: you choose the project, branch, PR and merge, and pick or launch the threads that do the work. tiny-agents opens no pull request and touches no repository.",
        "",
        RETURN_NOTE,
        "",
        "Request:",
        "Tidy the readme.",
      ].join("\n"),
    );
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
      "checks",
      "question",
    ]);
    expect(ORCHESTRATOR_OUTPUT_SCHEMA.properties.pullRequests.items.required).toEqual([
      "url",
      "merged",
    ]);
  });

  it("sends the owner's answer as a marked reply that asks for a new result", async () => {
    const { t3, server } = client();
    expect(await t3.reply(ORCHESTRATOR, "req1", "Yes, merge it.", "req1-reply-1")).toEqual({
      runId: runOf(1),
    });
    expect(server.calls()[0]!.arguments).toEqual({
      threadId: ORCHESTRATOR,
      mode: "queue",
      clientRequestId: "req1-reply-1",
      outputSchema: ORCHESTRATOR_OUTPUT_SCHEMA,
      message: [
        "[tiny-agents reply req1]",
        "The owner answers about the tiny-agents request req1.",
        RETURN_NOTE,
        "",
        "Yes, merge it.",
      ].join("\n"),
    });
  });

  it("steers a marked cancel that asks for no result into the running turn, and answers with that turn", async () => {
    const { t3, server } = client();
    const { runId } = await t3.start({ requestId: "req1", brief: "x" });
    expect(await t3.cancel(ORCHESTRATOR, "req1", "req1-cancel-1")).toEqual({ runId });
    expect(server.calls()[1]!.arguments).toEqual({
      threadId: ORCHESTRATOR,
      mode: "steer",
      clientRequestId: "req1-cancel-1",
      message: [
        "[tiny-agents cancel req1]",
        "The owner stopped the tiny-agents request req1. Stop the work you started for it and do not open or merge anything more for it. No structured output is needed.",
      ].join("\n"),
    });
  });

  it("queues the cancel when no turn runs to steer", async () => {
    const { t3, server } = client();
    expect(await t3.cancel(ORCHESTRATOR, "req1", "req1-cancel-1")).toEqual({ runId: runOf(1) });
    expect(server.calls().map((call) => (call.arguments as { mode: string }).mode)).toEqual([
      "steer",
      "queue",
    ]);
    expect(server.queued).toMatchObject([
      { mode: "queue", clientRequestId: "req1-cancel-1-queued" },
    ]);
  });

  it("tells when a run's turn has ended", async () => {
    const { t3, server } = client();
    const { runId } = await t3.start({ requestId: "req1", brief: "x" });
    expect(await t3.ended(ORCHESTRATOR, runId)).toBe(false);
    server.end(runId, "completed");
    expect(await t3.ended(ORCHESTRATOR, runId)).toBe(true);
    expect(server.calls().at(-1)).toEqual({
      name: "t3_thread_wait",
      arguments: { threadId: ORCHESTRATOR, runId, timeoutMs: 5000 },
    });
  });

  it("reads a run as waiting until the orchestrator returns its result", async () => {
    const { t3, server } = client();
    const { runId } = await t3.start({ requestId: "req1", brief: "x" });
    expect(await t3.read(ORCHESTRATOR, runId)).toEqual({ state: "waiting" });
    expect(server.calls().at(-1)).toEqual({
      name: "t3_thread_wait",
      arguments: { threadId: ORCHESTRATOR, runId, untilOutput: true, timeoutMs: 5000 },
    });
    server.finish(runId, DONE);
    expect(await t3.read(ORCHESTRATOR, runId)).toEqual({ state: "output", output: DONE });
  });

  it("reads a result sent as JSON text, and a question that needs the owner", async () => {
    const { t3, server } = client();
    const { runId } = await t3.start({ requestId: "req1", brief: "x" });
    const asking = {
      requestId: "req1",
      status: "needs_user",
      summary: "Two ways to fix it.",
      threads: [],
      pullRequests: [],
      question: "Round up or down?",
    };
    server.finish(runId, JSON.stringify(asking));
    expect(await t3.read(ORCHESTRATOR, runId)).toEqual({ state: "output", output: asking });
  });

  it("reads a run whose turn ended with no result as waiting, since a later turn may submit it", async () => {
    const { t3, server } = client();
    const { runId } = await t3.start({ requestId: "req1", brief: "x" });
    server.end(runId, "completed");
    expect(await t3.read(ORCHESTRATOR, runId)).toEqual({ state: "waiting" });
    server.finish(runId, DONE);
    expect(await t3.read(ORCHESTRATOR, runId)).toEqual({ state: "output", output: DONE });
  });

  it("reads a run as lost when its result does not fit", async () => {
    const { t3, server } = client();
    const second = await t3.start({ requestId: "req2", brief: "y" });
    server.finish(second.runId, { status: "great" });
    expect(await t3.read(ORCHESTRATOR, second.runId)).toEqual({
      state: "lost",
      note: "T3 Code returned a result that does not fit the tiny-agents schema.",
    });
  });

  it("says what is missing before it calls T3 Code at all", async () => {
    const noUrl = client({ url: undefined });
    await expect(noUrl.t3.start({ requestId: "r", brief: "x" })).rejects.toThrow(T3NotSetUp);
    const noToken = client({ token: "" });
    await expect(noToken.t3.check()).rejects.toThrow(
      "T3 Code is not set up: it needs its server URL and a sign-in. Add both in Settings → Use from other apps.",
    );
    const nothing = client({ url: "", token: "", thread: "" });
    await expect(nothing.t3.start({ requestId: "r", brief: "x" })).rejects.toThrow(
      "T3 Code is not set up: it needs its server URL and a sign-in. Add both in Settings → Use from other apps.",
    );
    expect(nothing.server.sent).toEqual([]);
    const noThread = client({ thread: "  " });
    await expect(noThread.t3.start({ requestId: "r", brief: "x" })).rejects.toThrow(
      "T3 Code has no orchestrator thread to hand work to. Add its thread id in Settings → Use from other apps.",
    );
    expect([noUrl, noToken, noThread].flatMap((one) => one.server.sent)).toEqual([]);
  });

  it("tells a refused token, an unreachable server and a refused call apart", async () => {
    const expired = client({ token: "old-token" });
    await expect(expired.t3.check()).rejects.toThrow(T3SignInNeeded);

    const down = client();
    down.server.state.unreachable = true;
    const offline = await down.t3.check().catch((error: unknown) => error);
    expect(offline).toBeInstanceOf(T3Offline);
    expect((offline as Error).message).toBe(
      "Could not reach T3 Code at https://t3.example.com/mcp (TypeError: fetch failed). Check that the server is running and the URL in Settings → Use from other apps is right.",
    );

    const broken = client();
    broken.server.state.status = 503;
    await expect(broken.t3.check()).rejects.toThrow(
      "T3 Code at https://t3.example.com/mcp answered HTTP 503: Down for repair. Check the URL in Settings → Use from other apps and that the server is up to date.",
    );

    const wrongThread = client({ thread: "nope" });
    const refusal = await wrongThread.t3.check().catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(T3Refused);
    expect((refusal as Error).message).toBe(
      "T3 Code could not run t3_thread_read: No thread nope. Fix that in T3 Code, then try again.",
    );
  });

  it("gives up on a request T3 Code never answers, as offline", async () => {
    const { t3, server } = client({ requestTimeoutMs: 50 });
    const { runId } = await t3.start({ requestId: "req1", brief: "x" });
    server.hang(runId);
    const hung = await t3.read(ORCHESTRATOR, runId).catch((error: unknown) => error);
    expect(hung).toBeInstanceOf(T3Offline);
    expect((hung as Error).message).toBe(
      "T3 Code at https://t3.example.com/mcp did not answer within 0.05s. Check that the server is running and not overloaded.",
    );
  });
});
