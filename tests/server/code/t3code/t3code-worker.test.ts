import { describe, expect, it } from "vite-plus/test";
import { workerProblems, type WorkerStart } from "@tiny-agents/code/contracts";
import { createT3CodeWorker } from "../../../../packages/t3code/src/index";

const THREAD = "mcp:launch:d4e608c13a420c8abd96b907945001aa1bd4a8197c390e8de41b819cb377caa0";
const RUN = "run:thread:mcp%3Alaunch%3Ad4e6:ordinal:2";
const LINK =
  "https://app.t3.codes/threads/9ed47e88-af89-4260-a71b-bc0aa0c5456e/mcp%3Alaunch%3Ad4e6";
const PROJECT = "c8bece40-da18-4c2a-b34f-fce5a5735b04";

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: { id?: number; method: string; params?: { name: string; arguments: unknown } };
}

type Reply = Record<string, unknown> | ((args: unknown) => Record<string, unknown>);

function ok(structuredContent: unknown): Record<string, unknown> {
  return {
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    structuredContent,
    isError: false,
  };
}

function refused(code: string, message: string): Record<string, unknown> {
  return {
    _meta: { "website.effect/toolError": { kind: "failure", tag: "OrchestratorMcpFailure" } },
    content: [
      { type: "text", text: JSON.stringify({ _tag: "OrchestratorMcpFailure", code, message }) },
    ],
    isError: true,
  };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fakeServer(tools: Record<string, Reply>, session = "e360b83b-5a80") {
  const sent: Sent[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Sent["body"];
    sent.push({ url: String(input), headers: init?.headers as Record<string, string>, body });
    if (body.method === "initialize") {
      return json(
        {
          jsonrpc: "2.0",
          id: body.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { logging: {}, tools: { listChanged: true }, completions: {} },
            serverInfo: { name: "T3 Code", version: "0.1.16" },
          },
        },
        200,
        { "mcp-session-id": session, "mcp-protocol-version": "2025-06-18" },
      );
    }
    if (body.method === "notifications/initialized") return new Response("", { status: 202 });
    const reply = tools[body.params!.name]!;
    const result = typeof reply === "function" ? reply(body.params!.arguments) : reply;
    return json({ jsonrpc: "2.0", id: body.id, result });
  }) as typeof globalThis.fetch;
  const calls = () =>
    sent.filter((one) => one.body.method === "tools/call").map((one) => one.body.params);
  return { fetch, sent, calls };
}

function workerFor(fetch: typeof globalThis.fetch) {
  return createT3CodeWorker({
    url: () => "https://t3.example.com/",
    token: () => "secret-token",
    fetch,
  });
}

function threadRead(thread: Record<string, unknown> = {}, items: unknown[] = []) {
  return ok({
    thread: {
      threadId: THREAD,
      projectId: PROJECT,
      title: "Add a hello file",
      link: LINK,
      createdBy: "agent",
      creationSource: "mcp",
      status: "completed",
      latestRunId: RUN,
      activeRunId: null,
      providerInstanceId: "claudeAgent",
      model: "claude-sonnet-5-5",
      runtimeMode: "full-access",
      interactionMode: "default",
      linkedPullRequest: null,
      titleRegeneration: null,
      branch: "tiny/hello-1",
      worktreePath: "/home/t3/worktrees/demo-repo/tiny-hello-1-7820626d08b96cb3",
      parentThreadId: null,
      relationshipToParent: null,
      runCount: 2,
      itemCount: 5,
      pendingRequestCount: 0,
      archived: false,
      settled: false,
      settledAt: null,
      snoozed: false,
      snoozedUntil: null,
      createdAt: "2026-12-12T12:32:52.830Z",
      updatedAt: "2026-12-12T12:32:57.579Z",
      ...thread,
    },
    recentRuns: [],
    items,
    nextPosition: 3,
    hasMore: false,
  });
}

function item(position: number, type: string, text: string | null, runId: string | null = RUN) {
  return {
    position,
    visibility: "local",
    sourceThreadId: THREAD,
    itemId: `turn-item:${position}`,
    runId,
    messageId: null,
    createdBy: "agent",
    creationSource: "provider",
    type,
    status: "completed",
    title: null,
    text,
    textTruncated: false,
    updatedAt: "2026-12-12T12:32:57.416Z",
  };
}

const START: WorkerStart = {
  key: "0f3c9a",
  binding: PROJECT,
  repo: "acme/shop",
  branch: "tiny/fix-cart",
  baseRef: "main",
  title: "Fix the cart total",
  brief: "The cart total ignores discounts. Fix it.",
};

const LAUNCHED = ok({
  threadId: THREAD,
  link: LINK,
  projectId: PROJECT,
  modelSelection: { instanceId: "claudeAgent", model: "claude-sonnet-5-5" },
  runId: "run:thread:mcp%3Alaunch%3Ad4e6:ordinal:1",
  status: "preparing",
});

const listedProject = (
  id: string,
  title: string,
  repositoryIdentity: Record<string, unknown> | null,
  archivedAt: string | null = null,
) => ({
  id,
  title,
  workspaceRoot: `/home/t3/${title}`,
  repositoryIdentity,
  defaultModelSelection: null,
  scripts: [],
  archivedAt,
  createdAt: "2026-12-12T16:50:46.401Z",
  updatedAt: "2026-12-12T16:50:46.401Z",
  deletedAt: null,
});

const githubIdentity = {
  canonicalKey: "github.com/ashiknesin/tiny-agents",
  locator: {
    source: "git-remote",
    remoteName: "origin",
    remoteUrl: "https://github.com/AshikNesin/tiny-agents.git",
  },
  rootPath: "/home/t3/gh-demo",
  displayName: "AshikNesin/tiny-agents",
  provider: "github",
  owner: "AshikNesin",
  name: "tiny-agents",
};

const projectRead = (defaultModelSelection: unknown) =>
  ok({ ...listedProject(PROJECT, "demo-repo", null), defaultModelSelection });

const WITH_DEFAULT = projectRead({ instanceId: "claudeAgent", model: "claude-sonnet-5-5" });

const provider = (providerInstanceId: string, models: string[], constraints: string[] = []) => ({
  providerInstanceId,
  driverKind: providerInstanceId,
  displayName: providerInstanceId,
  models: models.map((id) => ({ id, label: id })),
  canRunChildTask: constraints.length === 0,
  canRunCrossProviderChildTask: constraints.length === 0,
  constraints,
});

describe("T3 Code worker", () => {
  it("fits the worker contract", () => {
    const worker = workerFor(fakeServer({}).fetch);
    expect(workerProblems(worker)).toEqual([]);
    expect(worker.id).toBe("t3code");
    expect(worker.label).toBe("T3 Code");
    expect(worker.capabilities).toEqual({ cancel: true, steer: true, idempotentStart: true });
    expect(worker.binding.label).toBe("T3 Code project");
  });

  it("says which setting is missing", () => {
    const { fetch } = fakeServer({});
    const settings: { url?: string; token?: string } = {};
    const worker = createT3CodeWorker({
      url: () => settings.url,
      token: () => settings.token,
      fetch,
    });
    expect(worker.problem()).toBe(
      "T3 Code needs the server URL and a token. Add them in Settings, Projects, Outside workers.",
    );
    settings.url = "https://t3.example.com";
    expect(worker.problem()).toBe(
      "T3 Code needs a token. Add it in Settings, Projects, Outside workers.",
    );
    settings.url = " ";
    settings.token = "secret-token";
    expect(worker.problem()).toBe(
      "T3 Code needs the server URL. Add it in Settings, Projects, Outside workers.",
    );
    settings.url = "https://t3.example.com";
    expect(worker.problem()).toBeUndefined();
  });

  it("launches a thread on a new worktree and branch, keyed for a safe retry", async () => {
    const server = fakeServer({ t3_project_read: WITH_DEFAULT, t3_thread_launch: LAUNCHED });
    const started = await workerFor(server.fetch).start(START);

    expect(started).toEqual({ ref: THREAD, url: LINK });
    expect(server.calls()).toEqual([
      { name: "t3_project_read", arguments: { projectId: PROJECT } },
      {
        name: "t3_thread_launch",
        arguments: {
          projectId: PROJECT,
          title: "Fix the cart total",
          workspaceStrategy: {
            type: "worktree",
            baseRef: "main",
            branch: "tiny/fix-cart",
            startFromOrigin: true,
          },
          message: [
            "You are working on the repository acme/shop for an orchestrator that reads your final message.",
            "- Work on the branch tiny/fix-cart, which was created from main. This checkout is already on it.",
            "- Commit your work on tiny/fix-cart and push that branch to the repository's remote.",
            "- Do not open a pull request. The orchestrator opens it.",
            "- End with a short summary of what changed and how you verified it.",
            "",
            "The cart total ignores discounts. Fix it.",
          ].join("\n"),
          clientRequestId: "0f3c9a",
        },
      },
    ]);
  });

  it("opens one MCP session with the bearer token and reuses it", async () => {
    const server = fakeServer({
      t3_project_read: WITH_DEFAULT,
      t3_thread_launch: LAUNCHED,
      t3_thread_read: threadRead(),
    });
    const worker = workerFor(server.fetch);
    await worker.start(START);
    await worker.status(THREAD);

    expect(server.sent.map((one) => one.body.method)).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/call",
      "tools/call",
      "tools/call",
    ]);
    expect(new Set(server.sent.map((one) => one.url))).toEqual(
      new Set(["https://t3.example.com/mcp"]),
    );
    expect(server.sent[0]!.headers.authorization).toBe("Bearer secret-token");
    expect(server.sent[0]!.headers["mcp-session-id"]).toBeUndefined();
    expect(server.sent[3]!.headers).toEqual({
      authorization: "Bearer secret-token",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-session-id": "e360b83b-5a80",
      "mcp-protocol-version": "2025-06-18",
    });
  });

  it("accepts the MCP URL as T3 Code's settings page copies it", async () => {
    const server = fakeServer({ t3_thread_read: threadRead() });
    const worker = createT3CodeWorker({
      url: () => "https://t3.example.com/mcp",
      token: () => "secret-token",
      fetch: server.fetch,
    });
    await worker.status(THREAD);
    expect(server.sent[0]!.url).toBe("https://t3.example.com/mcp");
  });

  it("passes a chosen model as T3 Code's provider and model", async () => {
    const server = fakeServer({ t3_thread_launch: LAUNCHED });
    const worker = workerFor(server.fetch);
    await worker.start({ ...START, model: "opencode/anthropic/claude-sonnet-5-5" });

    expect(server.calls()[0]!.arguments).toMatchObject({
      modelSelection: { instanceId: "opencode", model: "anthropic/claude-sonnet-5-5" },
    });
    await expect(worker.start({ ...START, model: "sonnet" })).rejects.toThrow(
      'T3 Code needs a model written as provider/model, but got "sonnet". Pick one from the model list, or leave it empty to use the T3 Code project\'s default model.',
    );
  });

  it("starts on the model the token's T3 Code session runs on when the project has no default", async () => {
    const server = fakeServer({
      t3_project_read: projectRead(null),
      orchestrator_capabilities: ok({
        inheritedProviderInstanceId: "claudeAgent",
        inheritedModel: "claude-opus-5-5",
        providers: [
          provider("codex", [], ["Provider instance is disabled."]),
          provider("pi", ["glm-coding-plan/glm-5.2"]),
          provider("claudeAgent", ["claude-sonnet-5-5", "claude-opus-5-5"]),
        ],
      }),
      t3_thread_launch: LAUNCHED,
    });
    await workerFor(server.fetch).start(START);

    expect(server.calls().map((call) => call?.name)).toEqual([
      "t3_project_read",
      "orchestrator_capabilities",
      "t3_thread_launch",
    ]);
    expect(server.calls()[2]!.arguments).toMatchObject({
      modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5" },
    });
  });

  it("starts on the first ready provider's first model when nothing else names one", async () => {
    const server = fakeServer({
      t3_project_read: projectRead(null),
      orchestrator_capabilities: ok({
        parentThreadId: null,
        providers: [
          provider("codex", ["gpt-5.5"], ["Provider instance is disabled."]),
          provider("cursor", []),
          provider("claudeAgent", ["claude-opus-5-5", "claude-sonnet-5-5"]),
          provider("pi", ["default"]),
        ],
      }),
      t3_thread_launch: LAUNCHED,
    });
    await workerFor(server.fetch).start(START);

    expect(server.calls()[2]!.arguments).toMatchObject({
      modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5" },
    });
  });

  it("says what to do when the project has no default and no provider is ready", async () => {
    const server = fakeServer({
      t3_project_read: projectRead(null),
      orchestrator_capabilities: ok({
        providers: [provider("codex", ["gpt-5.5"], ["Provider instance is disabled."])],
      }),
    });
    await expect(workerFor(server.fetch).start(START)).rejects.toThrow(
      "T3 Code has no provider ready to run a model, and the T3 Code project has no default model. Turn on a provider in T3 Code, or pick a model for the task.",
    );
    expect(server.calls().map((call) => call?.name)).toEqual([
      "t3_project_read",
      "orchestrator_capabilities",
    ]);
  });

  it("lists the models of every provider and marks the ones that can run", async () => {
    const server = fakeServer({
      orchestrator_capabilities: ok({
        parentThreadId: null,
        runtimeMode: "full-access",
        interactionMode: "default",
        providers: [
          {
            providerInstanceId: "claudeAgent",
            driverKind: "claudeAgent",
            displayName: "Claude",
            models: [{ id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", options: [] }],
            omittedModels: 10,
            canRunChildTask: true,
            canRunCrossProviderChildTask: true,
            constraints: [],
          },
          {
            providerInstanceId: "pi",
            driverKind: "pi",
            displayName: null,
            models: [{ id: "default" }],
            canRunChildTask: false,
            canRunCrossProviderChildTask: false,
            constraints: ["Provider instance is disabled."],
          },
        ],
      }),
    });

    expect(await workerFor(server.fetch).models!()).toEqual([
      { id: "claudeAgent/claude-sonnet-5-5", label: "Claude: Claude Sonnet 5.5", ready: true },
      { id: "pi/default", label: "pi: default", ready: false },
    ]);
  });

  it("queues a follow-up, or steers the running turn", async () => {
    const server = fakeServer({
      t3_thread_send: ok({
        threadId: THREAD,
        link: LINK,
        messageId: "message:mcp:client%3Ab980:thread-send:t1-1",
        runId: RUN,
        status: "queued",
        delivery: "queued",
      }),
    });
    const worker = workerFor(server.fetch);
    await worker.send(THREAD, "Also update the docs.", { key: "t1-1", steer: false });
    await worker.send(THREAD, "Stop, use the other file.", { key: "t1-2", steer: true });

    expect(server.calls()).toEqual([
      {
        name: "t3_thread_send",
        arguments: {
          threadId: THREAD,
          message: "Also update the docs.",
          mode: "queue",
          clientRequestId: "t1-1",
        },
      },
      {
        name: "t3_thread_send",
        arguments: {
          threadId: THREAD,
          message: "Stop, use the other file.",
          mode: "auto",
          clientRequestId: "t1-2",
        },
      },
    ]);
  });

  it.each([
    ["idle", "idle"],
    ["preparing", "queued"],
    ["queued", "queued"],
    ["starting", "running"],
    ["running", "running"],
    ["waiting", "running"],
    ["completed", "idle"],
    ["interrupted", "cancelled"],
    ["cancelled", "cancelled"],
    ["rolled_back", "cancelled"],
  ])("reads T3 status %s as %s with one short read", async (status, state) => {
    const server = fakeServer({ t3_thread_read: threadRead({ status }) });
    expect(await workerFor(server.fetch).status(THREAD)).toEqual({ state });
    expect(server.calls()).toEqual([
      { name: "t3_thread_read", arguments: { threadId: THREAD, limit: 1 } },
    ]);
  });

  it("reports a pending approval or question as needing input", async () => {
    const server = fakeServer({
      t3_thread_read: threadRead({ status: "running", pendingRequestCount: 1 }),
    });
    expect(await workerFor(server.fetch).status(THREAD)).toEqual({
      state: "needs_input",
      note: `T3 Code is waiting for an approval or an answer. Reply in T3 Code: ${LINK}`,
    });
  });

  it("does not ask for input once the run has ended", async () => {
    const server = fakeServer({
      t3_thread_read: threadRead({ status: "completed", pendingRequestCount: 1 }),
    });
    expect(await workerFor(server.fetch).status(THREAD)).toEqual({ state: "idle" });
  });

  it("reports a failed run with the error T3 Code recorded", async () => {
    const server = fakeServer({
      t3_thread_read: (args) =>
        (args as { view?: string }).view === "activity"
          ? threadRead({ status: "failed" }, [
              item(4, "command_execution", "$ pnpm test"),
              item(5, "error", "Claude usage limit reached. Resets at 6pm."),
              item(6, "checkpoint", "[]"),
            ])
          : threadRead({ status: "failed" }),
    });
    expect(await workerFor(server.fetch).status(THREAD)).toEqual({
      state: "failed",
      note: "Claude usage limit reached. Resets at 6pm.",
    });
    expect(server.calls()[1]).toEqual({
      name: "t3_thread_read",
      arguments: { threadId: THREAD, view: "activity", limit: 20, maxCharsPerItem: 2000 },
    });
  });

  it("returns the last reply of the latest run with its branch and pull request", async () => {
    const pullRequest = {
      projectId: PROJECT,
      repository: "acme/shop",
      number: 12,
      url: "https://github.com/acme/shop/pull/12",
    };
    const server = fakeServer({
      t3_thread_read: threadRead({ linkedPullRequest: pullRequest }, [
        item(4, "assistant_message", "DONE-ONE", "run:thread:mcp%3Alaunch%3Ad4e6:ordinal:1"),
        item(13, "user_message", "Now reply with DONE-TWO only."),
        item(14, "assistant_message", "Looking at the cart code first."),
        item(17, "assistant_message", "Fixed the total and ran the cart tests."),
        item(18, "checkpoint", null),
      ]),
    });

    expect(await workerFor(server.fetch).result(THREAD)).toEqual({
      summary: "Fixed the total and ran the cart tests.",
      branch: "tiny/hello-1",
      pullRequestUrl: "https://github.com/acme/shop/pull/12",
    });
    expect(server.calls()).toEqual([
      {
        name: "t3_thread_read",
        arguments: { threadId: THREAD, limit: 10, maxCharsPerItem: 20000 },
      },
    ]);
  });

  it("falls back to the watched pull request and to a plain summary", async () => {
    const watched = fakeServer({
      t3_thread_read: threadRead(
        {
          branch: null,
          pullRequests: [
            {
              projectId: PROJECT,
              repository: "acme/shop",
              number: 15,
              url: "https://github.com/acme/shop/pull/15",
              source: "agent",
              state: "open",
              watching: true,
              watchStartedAt: null,
            },
          ],
        },
        [item(0, "user_message", "Fix it.")],
      ),
    });
    expect(await workerFor(watched.fetch).result(THREAD)).toEqual({
      summary: "T3 Code finished without a final message.",
      pullRequestUrl: "https://github.com/acme/shop/pull/15",
    });
  });

  it("stops the thread the way T3 Code's Stop button does", async () => {
    const server = fakeServer({
      t3_thread_interrupt: ok({ threadId: THREAD, runId: RUN, status: "interrupt_requested" }),
    });
    await workerFor(server.fetch).cancel!(THREAD);
    expect(server.calls()).toEqual([
      { name: "t3_thread_interrupt", arguments: { threadId: THREAD, stop: true } },
    ]);
  });

  it("switches a thread's model the way `t3 thread configure` does", async () => {
    const server = fakeServer({ t3_thread_configure: ok({ sequence: 42 }) });
    await workerFor(server.fetch).configure!(THREAD, { model: "claudeAgent/claude-opus-5-5" });
    expect(server.calls()).toEqual([
      {
        name: "t3_thread_configure",
        arguments: {
          threadId: THREAD,
          modelSelection: { instanceId: "claudeAgent", model: "claude-opus-5-5" },
        },
      },
    ]);
  });

  it("passes the check by listing one project with the token", async () => {
    const server = fakeServer({ t3_project_list: ok({ projects: [], nextCursor: null }) });
    expect(await workerFor(server.fetch).check()).toBeUndefined();
    expect(server.calls()).toEqual([{ name: "t3_project_list", arguments: { limit: 1 } }]);
  });

  it("fails the check with how to get a new token when T3 Code answers 401", async () => {
    const fetch = (async () =>
      json(
        { error: "invalid_mcp_credential", message: "A valid T3 Code MCP credential is required." },
        401,
      )) as typeof globalThis.fetch;
    expect(await workerFor(fetch).check()).toBe(
      "T3 Code refused the token (HTTP 401): it is wrong, expired or revoked. Sign in again from Settings, Projects, Outside workers, T3 Code. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine.",
    );
  });

  it("suggests the projects, a checkout of the repository first, without archived ones", async () => {
    const server = fakeServer({
      t3_project_list: ok({
        projects: [
          listedProject("c8bece40-da18-4c2a-b34f-fce5a5735b04", "demo-repo", null),
          listedProject(
            "0d1e2f3a-0000-4000-8000-000000000001",
            "old",
            githubIdentity,
            "2026-12-01T00:00:00.000Z",
          ),
          listedProject("78ed8b72-677c-4215-87ed-883bcd5b2e95", "gh-demo", githubIdentity),
        ],
        nextCursor: null,
      }),
    });
    expect(await workerFor(server.fetch).binding.suggest!("AshikNesin/tiny-agents")).toEqual([
      {
        value: "78ed8b72-677c-4215-87ed-883bcd5b2e95",
        label: "gh-demo · AshikNesin/tiny-agents",
        matchesRepo: true,
      },
      {
        value: "c8bece40-da18-4c2a-b34f-fce5a5735b04",
        label: "demo-repo · /home/t3/demo-repo",
        matchesRepo: false,
      },
    ]);
  });

  it("reads every page of projects", async () => {
    const server = fakeServer({
      t3_project_list: (args) =>
        (args as { cursor?: number }).cursor === 100
          ? ok({ projects: [listedProject("p-2", "two", null)], nextCursor: null })
          : ok({ projects: [listedProject("p-1", "one", null)], nextCursor: 100 }),
    });
    const choices = await workerFor(server.fetch).binding.suggest!("acme/web");
    expect(choices.map((c) => c.value)).toEqual(["p-1", "p-2"]);
    expect(server.calls()).toEqual([
      { name: "t3_project_list", arguments: { limit: 100 } },
      { name: "t3_project_list", arguments: { limit: 100, cursor: 100 } },
    ]);
  });

  it("tells the owner how to get a new token when T3 Code answers 401", async () => {
    const fetch = (async () =>
      json(
        { error: "invalid_mcp_credential", message: "A valid T3 Code MCP credential is required." },
        401,
        { "www-authenticate": 'Bearer error="invalid_token"' },
      )) as typeof globalThis.fetch;

    await expect(workerFor(fetch).status(THREAD)).rejects.toThrow(
      "T3 Code refused the token (HTTP 401): it is wrong, expired or revoked. Sign in again from Settings, Projects, Outside workers, T3 Code. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine.",
    );
  });

  it("passes on the reason when T3 Code refuses a tool call", async () => {
    const server = fakeServer({
      t3_project_read: WITH_DEFAULT,
      t3_thread_launch: refused(
        "invalid_request",
        "Pass modelSelection: the project has no default model. orchestrator_capabilities lists providers and models.",
      ),
    });
    await expect(workerFor(server.fetch).start(START)).rejects.toThrow(
      "T3 Code could not run t3_thread_launch: Pass modelSelection: the project has no default model. orchestrator_capabilities lists providers and models. Fix that in T3 Code or in the project's Code settings, then try again.",
    );
  });

  it("rejects a result that is not the shape T3 Code documents", async () => {
    const server = fakeServer({ t3_thread_read: ok({ thread: { status: "paused" }, items: [] }) });
    await expect(workerFor(server.fetch).status(THREAD)).rejects.toThrow(
      "T3 Code sent an unexpected t3_thread_read result. Update T3 Code or @tiny-agents/t3code so they match.",
    );
  });

  it("names the server when it cannot be reached", async () => {
    const fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof globalThis.fetch;
    await expect(workerFor(fetch).status(THREAD)).rejects.toThrow(
      "Could not reach T3 Code at https://t3.example.com/mcp (TypeError: fetch failed). Check that the server is running and the URL in Settings, Projects, Outside workers is right.",
    );
  });

  it("starts a new session when T3 Code has forgotten the old one", async () => {
    const server = fakeServer({ t3_thread_read: threadRead({ status: "running" }) });
    let restarted = false;
    const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      if (restarted && headers["mcp-session-id"] === "e360b83b-5a80") {
        restarted = false;
        return json(
          {
            jsonrpc: "2.0",
            id: 9,
            error: {
              code: -32600,
              message:
                "Unknown or expired MCP-Session-Id; send initialize without an MCP-Session-Id header to start a new session",
            },
          },
          404,
        );
      }
      return server.fetch(input, init);
    }) as typeof globalThis.fetch;
    const worker = workerFor(fetch);
    await worker.status(THREAD);
    restarted = true;

    expect(await worker.status(THREAD)).toEqual({ state: "running" });
    expect(server.sent.map((one) => one.body.method)).toEqual([
      "initialize",
      "notifications/initialized",
      "tools/call",
      "initialize",
      "notifications/initialized",
      "tools/call",
    ]);
  });

  it("reads a reply sent as an event stream", async () => {
    const fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      if (body.method === "notifications/initialized") return new Response("", { status: 202 });
      const result =
        body.method === "initialize"
          ? { protocolVersion: "2025-06-18", capabilities: {} }
          : threadRead({ status: "queued" });
      const notice = { jsonrpc: "2.0", method: "notifications/message", params: { level: "info" } };
      const reply = { jsonrpc: "2.0", id: body.id, result };
      return new Response(
        `event: message\ndata: ${JSON.stringify(notice)}\n\nevent: message\ndata: ${JSON.stringify(reply)}\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }) as typeof globalThis.fetch;

    expect(await workerFor(fetch).status(THREAD)).toEqual({ state: "queued" });
  });
});
