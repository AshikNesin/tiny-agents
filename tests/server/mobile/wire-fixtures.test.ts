import fs from "node:fs";
import path from "node:path";
import { runTick } from "@groot/jobs/server/tick";
import { notificationService } from "@groot/core/notification/notification.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { TranscriptItem } from "@tiny-agents/code/contracts";
import { api, createTestApp, type TestApp } from "../helpers";
import {
  bots,
  codeProjects,
  codeThreads,
  connections,
  db,
  users,
} from "../../../apps/web/src/server/db";
import { artifactStore } from "../../../apps/web/src/server/api/artifacts/artifacts.store";
import { installAppForTests } from "../../../apps/web/src/server/app-root";
import { createWorkspace } from "../../../apps/web/src/server/api/code/code.workspace";
import { reviewsPlugin } from "../../../apps/web/src/server/api/reviews/reviews.plugin";
import type { PluginHost } from "../../../apps/web/src/server/plugins";
import { bareRepo, localExec, sh } from "../code/projects/local-exec";
import { fakeGitHub } from "../code/projects/fake-github";
import { createCodeHub, setCodeHub } from "../../../apps/web/src/server/api/code/code.hub";
import { ensureThread } from "../../../apps/web/src/server/api/code/code.threads";
import { registerRoutineJobs } from "../../../apps/web/src/server/api/routines/routines.jobs";
import { NOTIFICATION_EVENTS } from "../../../apps/web/src/server/api/notifications/notifications.events";
import {
  authToken,
  closeAppRuntime,
  startTestSettled,
  eventually,
  openAppRuntime,
  resetAppTables,
  TEST_MODEL,
  until,
} from "../fixtures";
import { useFreshTestDatabase } from "../fixtures/test-db";
import { fakeHarness, type FakeHarness } from "../code/fake-harness";
import { createRecorder, normalize, type Recorder, type TraceStep } from "../golden/recorder";
import { eq } from "drizzle-orm";
import { hashPassword } from "@groot/core/utils/password.utils";
import { setBrowserSessionsForTests } from "../../../apps/web/src/server/api/bots/browser.sessions";
import { resetVncTicketsForTests } from "../../../apps/web/src/server/api/live/browser.vnc";
import { setTerminalServiceForTests } from "../../../apps/web/src/server/api/terminal/terminal.instance";
import {
  createBrowserSessions,
  type BrowserSession,
  type BrowserSessions,
} from "../../../packages/agent/src/toolkits/browser";
import type {
  TerminalService,
  TerminalSessionRow,
} from "../../../packages/sandbox/src/terminal/terminal";

const WIRE = path.join(import.meta.dirname, "../../../mobile/android/app/src/test/resources/wire");
const UPDATE = process.env.MOBILE_FIXTURES_UPDATE === "1";
const RERUN = "Run pnpm mobile:fixtures to rewrite them, then fix the Android parser it breaks.";

const app = createTestApp();
let token = "";
let stopSettled: () => Promise<void> = async () => {};
let fake: FakeHarness;

let stopReviews: (() => void | Promise<void>) | undefined;

beforeEach(async () => {
  vi.stubEnv("SANDBOX_HOST", "sandbox.example.com");
  vi.stubEnv("SANDBOX_USER", "exedev");
  await useFreshTestDatabase();
  token = await authToken("android-wire@example.com");
  const runtime = await openAppRuntime();
  stopSettled = startTestSettled(runtime);
  registerRoutineJobs();
  notificationService.defineEvents(NOTIFICATION_EVENTS);
  await resetAppTables();
  fake = fakeHarness();
  setCodeHub(createCodeHub({ instances: [fake], listDebounceMs: 5 }))!.start();
});
afterEach(async () => {
  await stopReviews?.();
  stopReviews = undefined;
  setCodeHub(undefined);
  await stopSettled();
  await closeAppRuntime();
  vi.unstubAllEnvs();
});

const BOT = { description: "Says it back", systemPrompt: "Be brief.", modelId: TEST_MODEL };

async function send<T>(route: string, method: string, json?: unknown): Promise<T> {
  const response = await api<T>(app, `/api/v1${route}`, {
    method,
    token,
    ...(json !== undefined ? { json } : {}),
  });
  expect(response.status, `${method} ${route}`).toBeLessThan(300);
  return response.body.data as T;
}

const ITEMS: TranscriptItem[] = [
  { kind: "user", id: "u1", text: "Fix the login callback", attachments: [] },
  {
    kind: "tool",
    id: "k1",
    tool: "bash",
    name: "Bash",
    input: { command: "pnpm test" },
    summary: "pnpm test",
    status: "done",
    exitCode: 0,
    output: "1 passed",
    images: [],
  },
  { kind: "assistant", id: "a1", text: "The callback is fixed." },
];

async function seedCode(): Promise<string> {
  const [project] = await db
    .insert(codeProjects)
    .values({
      name: "web",
      repoOwner: "acme",
      repoName: "web",
      baseBranch: "main",
      checkoutPath: "/code/acme--web/checkout",
    })
    .returning();
  const id = await ensureThread("fake", "t1", {
    projectId: project!.id,
    title: "Fix the login callback",
    branch: "ta/fix-login",
    worktree: "/code/acme--web/worktrees/ta_fix-login",
  });
  fake.threads.push({ ...(await fake.getThread("t1")).thread, title: "Fix the login callback" });
  fake.items.set("t1", ITEMS);
  fake.emit({ type: "threads" });
  await eventually(async () => {
    expect(await send<unknown[]>("/code/threads", "GET")).toHaveLength(1);
  });
  return id;
}

type ListedBot = { id: string; replying: boolean; lastMessagePreview: string | null };

async function chat(botId: string, requestId: string, text: string): Promise<void> {
  await send(`/bots/${botId}/messages`, "POST", { requestId, text });
  await until(async () => {
    const row = (await send<ListedBot[]>("/bots", "GET")).find((b) => b.id === botId);
    return row && !row.replying && row.lastMessagePreview === `Echo: ${text}`;
  }, `the turn "${text}" settled`);
}

async function record(): Promise<{ steps: TraceStep[]; home: string }> {
  const { recorder: r, steps } = createRecorder(app, () => token);
  const bot = await send<{ id: string }>("/bots", "POST", { ...BOT, name: "Echo" });
  const pinned = await send<{ id: string }>("/bots", "POST", { ...BOT, name: "Pinned" });
  await send(`/bots/${pinned.id}/pin`, "POST", { pinned: true });
  await chat(bot.id, "wire-turn-0001", "first");
  await send(`/bots/${bot.id}/reset`, "POST");
  await chat(bot.id, "wire-turn-0002", "hello");
  const [owner] = await db.select().from(bots).where(eq(bots.id, bot.id));
  await artifactStore.create(owner!.conversationId!, {
    idempotencyKey: "wire-artifact-1",
    title: "Trip plan",
    name: "trip-plan.md",
    content: "# Trip plan\n\n- Pack\n- Fly\n",
  });
  await send("/memory/pages", "PUT", {
    scope: "owner",
    path: "USER.md",
    content: "- Prefers window seats",
  });
  const routine = await send<{ id: string }>("/routines", "POST", {
    botId: bot.id,
    name: "Hourly check",
    prompt: "Check the weather",
    schedule: { kind: "interval", minutes: 60 },
  });
  await send(`/routines/${routine.id}/run`, "POST");
  await runTick();
  await until(async () => {
    const { runs } = await send<{ runs: Array<{ status: string }> }>(
      `/routines/${routine.id}/runs`,
      "GET",
    );
    return runs[0] && runs[0].status !== "awaiting";
  }, "the routine run settled");
  await send("/tasks", "POST", {
    title: "Book flights",
    description: "To Tokyo",
    priority: "high",
  });
  await send("/skills", "POST", {
    name: "haiku",
    description: "Write haiku",
    body: "Write in 5-7-5.",
    botIds: [bot.id],
  });
  await send("/people", "POST", {
    name: "Priya",
    email: "priya-wire@example.com",
    password: crypto.randomUUID(),
  });
  const threadId = await seedCode();

  const base = `/api/v1/bots/${bot.id}`;
  await r.http("get-auth-me", "/api/v1/auth/me");
  await r.http("get-bots", "/api/v1/bots");
  await r.http("get-bots-id", base);
  const [snapshot] = await r.sse("get-bots-id-stream", `${base}/stream`, (f) => f.length > 0);
  const newest = (snapshot as { state: { messages: Array<{ id: string }> } }).state.messages.at(
    -1,
  )!;
  await r.http("get-bots-id-messages", `${base}/messages?before=${newest.id}&limit=50`);
  const past = await r.http("get-bots-id-chats", `${base}/chats`);
  const chatId = (past as { chats: Array<{ id: string }> }).chats[0]!.id;
  await r.http("get-bots-id-chats-chatid", `${base}/chats/${chatId}`);
  await r.http("get-memory-pages", "/api/v1/memory/pages");
  await r.http("get-models", "/api/v1/models");
  await r.http("get-capabilities", "/api/v1/capabilities");
  await r.http("get-routines", "/api/v1/routines");
  await r.http("get-routines-id-runs", `/api/v1/routines/${routine.id}/runs?limit=20`);
  await r.http("get-tasks", "/api/v1/tasks");
  await r.http("get-skills", "/api/v1/skills");
  await r.http("get-people", "/api/v1/people");
  await r.http("get-notifications-settings", "/api/v1/notifications/settings");
  await r.http("get-code-status", "/api/v1/code/status");
  await r.http("get-code-projects", "/api/v1/code/projects");
  await r.http("get-code-threads", "/api/v1/code/threads");
  await r.http("get-code-threads-id", `/api/v1/code/threads/${threadId}`);
  await r.http("get-code-harnesses-id-models", "/api/v1/code/harnesses/fake/models");
  let pushed = false;
  await r.sse("get-code-threads-id-events", `/api/v1/code/threads/${threadId}/events`, (f) => {
    if (f.length === 1 && !pushed) {
      pushed = true;
      fake.push("t1", {
        type: "items",
        items: [{ kind: "assistant", id: "a2", text: "The tests pass now." }],
        cursor: 4,
      });
      fake.push("t1", { type: "partial", text: "Checking", thinking: "" });
      fake.push("t1", { type: "state", working: true, context: { used: 1200, max: 200000 } });
    }
    return f.length >= 4;
  });
  fake.updateSettings = async (_nativeId, change) => ({
    model: null,
    effort: null,
    permissionMode: null,
    ...change,
  });
  await r.http("post-code-threads-id-settings", `/api/v1/code/threads/${threadId}/settings`, {
    method: "POST",
    json: { model: "model-1" },
  });
  await r.sse("get-code-events", "/api/v1/code/events", (f) => f.length >= 2);
  await r.sse("get-events", "/api/v1/events", (f) => f.length > 0);
  await recordLive(r, bot.id);
  await recordOwnerTools(r, steps);
  const home = await recordPulls(r);
  const [artifact] = (await r.http("get-artifacts", "/api/v1/artifacts")) as Array<{ id: string }>;
  await r.http("get-bots-id-artifacts-artifactid", `${base}/artifacts/${artifact!.id}`);
  await r.http(
    "get-bots-id-artifacts-artifactid-versions-seq",
    `${base}/artifacts/${artifact!.id}/versions/1`,
  );
  return { steps, home };
}

const REVIEW_WORKSPACE = {
  diffs: false,
  findFiles: false,
  uploads: false,
  skills: false,
  browse: false,
  worktrees: false,
  requiresCwd: true,
};

const author = (login: string) => ({
  login,
  type: "user" as const,
  association: "MEMBER" as const,
});

async function recordPulls(r: Recorder): Promise<string> {
  await db.delete(codeThreads);
  await db.delete(codeProjects);
  const local = localExec();
  try {
    const bare = await bareRepo(local);
    const github = fakeGitHub(local, bare);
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
          throw new Error("no GitHub App setup in the wire fixtures");
        },
      },
    });
    const work = fakeHarness("work", { workspace: REVIEW_WORKSPACE });
    const hub = setCodeHub(createCodeHub({ instances: [work], listDebounceMs: 5 }))!;
    stopReviews = reviewsPlugin.start!({} as PluginHost)?.stop;
    hub.start();
    const project = await send<{ id: string }>("/code/projects", "POST", {
      repo: "acme/web",
      defaultInstanceId: "work",
    });

    const { threadId } = await send<{ threadId: string }>("/code/threads", "POST", {
      projectId: project.id,
      message: "Fix the login flow",
    });
    const row = await db.query.codeThreads.findFirst({ where: eq(codeThreads.id, threadId) });
    await sh(
      local,
      `cd ${row!.worktree} && printf 'x\\n' > src/login.ts && git add -A && git commit --quiet -m 'Fix the login flow'`,
    );
    const thread = `/api/v1/code/threads/${encodeURIComponent(threadId)}`;
    await r.http("post-code-threads-id-publish", `${thread}/publish`, { method: "POST", json: {} });
    const pull = github.pull(1);
    pull.checks.push({
      name: "test",
      state: "failure",
      startedAt: "2026-11-06T06:00:00Z",
      completedAt: "2026-11-06T06:10:00Z",
      url: "https://github.com/acme/web/actions/runs/1",
      jobId: 1,
    });
    pull.reviews.push({
      id: "R_1",
      author: author("carol"),
      state: "CHANGES_REQUESTED",
      body: "One thing.",
      submittedAt: "2026-11-06T06:20:00Z",
    });
    pull.threads.push({
      id: "T_1",
      path: "src/login.ts",
      line: 1,
      startLine: null,
      side: "RIGHT",
      resolved: false,
      outdated: false,
      comments: [
        {
          id: "C_1",
          databaseId: 11,
          author: author("carol"),
          body: "Why x?",
          createdAt: "2026-11-06T06:20:00Z",
        },
      ],
    });
    await r.http("get-code-threads-id-pr", `${thread}/pr?fresh=true`);

    const fork = path.join(local.home, "fork");
    await sh(
      local,
      [
        `git clone --quiet ${bare} ${fork}`,
        `cd ${fork}`,
        `printf 'export const a = 2;\\n' > src/a.ts`,
        `printf 'export const retry = 3;\\n' > src/retry.ts`,
        `git add -A && git commit --quiet -m change`,
        `git push --quiet --force origin HEAD:refs/pull/7/head`,
      ].join(" && "),
    );
    github.pulls.push({
      number: 7,
      author: "maria",
      head: "maria:retry-webhooks",
      base: "main",
      title: "Retry webhooks with backoff",
      body: "Retries failed webhooks.",
      draft: false,
      state: "open",
      mergeable: "mergeable",
      checks: [],
      reviews: [],
      threads: [
        {
          id: "T_7",
          path: "src/retry.ts",
          line: 1,
          startLine: null,
          side: "RIGHT",
          resolved: false,
          outdated: false,
          comments: [
            {
              id: "C_7",
              databaseId: 17,
              author: author("carol"),
              body: "Why 3?",
              createdAt: "2026-11-06T06:20:00Z",
            },
          ],
        },
      ],
      fromFork: true,
      inMergeQueue: false,
      queueRemovals: [],
    });
    const review = await r.http("post-code-reviews", "/api/v1/code/reviews", {
      method: "POST",
      json: { pr: "acme/web#7" },
    });
    const { id, key } = review as { id: string; key: string };
    await send(`/code/reviews/${id}/agent-review`, "POST");
    const reviewer = work.created.length;
    work.items.set(`t${reviewer}`, [
      {
        kind: "assistant",
        id: "a1",
        text: `\`\`\`review-report\n${JSON.stringify({
          brief: "Retries three times.",
          findings: [
            {
              severity: "nit",
              title: "Name it",
              body: "Name the 3.",
              path: "src/retry.ts",
              line: 1,
            },
          ],
        })}\n\`\`\``,
      },
    ]);
    work.endTurn(`t${reviewer}`);
    let findings: Array<{ id: string }> = [];
    await eventually(async () => {
      findings = (await send<{ findings: Array<{ id: string }> }>(`/code/reviews/${id}`, "GET"))
        .findings;
      expect(findings).toHaveLength(1);
    });
    await r.http("get-code-reviews", "/api/v1/code/reviews");
    await r.http("get-code-reviews-id", `/api/v1/code/reviews/${id}`);
    await r.http(
      "post-code-reviews-id-findings-findingid",
      `/api/v1/code/reviews/${id}/findings/${findings[0]!.id}`,
      { method: "POST", json: { action: "dismiss" } },
    );
    await r.http("get-code-reviews-id-threads", `/api/v1/code/reviews/${id}/threads`);
    const reviewThread = `/api/v1/code/threads/${encodeURIComponent(key)}`;
    await r.http("get-code-threads-id-review-files", `${reviewThread}/review/files`);
    await r.http("get-code-threads-id-review-file", `${reviewThread}/review/file?path=src%2Fa.ts`);
    await send(`/code/threads/${encodeURIComponent(key)}/review/drafts?target=github`, "POST", {
      path: "src/a.ts",
      side: "new",
      startLine: 1,
      endLine: 1,
      quote: "export const a = 2;",
      body: "Why 2?",
    });
    await r.http(
      "get-code-threads-id-review-drafts-github",
      `${reviewThread}/review/drafts?target=github`,
    );
    github.inbox = [
      {
        reason: "requested",
        repo: { owner: "acme", name: "web" },
        number: 7,
        title: "Retry webhooks with backoff",
        url: "https://github.com/acme/web/pull/7",
        author: "maria",
        draft: false,
        updatedAt: "2026-11-06T06:00:00Z",
        headSha: "head7",
        decision: null,
        lastReview: null,
        bot: false,
      },
    ];
    await r.http("get-code-reviews-inbox", "/api/v1/code/reviews/inbox");
    return local.home;
  } finally {
    installAppForTests({ codeGitHub: undefined });
    local.cleanup();
  }
}

const PASSWORD = "android-wire-step-up";

function liveBrowser(): BrowserSessions {
  const page: BrowserSession = {
    url: () => "https://example.com/",
    navigate: async () => ({ url: "https://example.com/", status: 200 }),
    snapshot: async () => "- body [ref=e1]",
    click: async () => ({ url: "https://example.com/" }),
    type: async () => ({ url: "https://example.com/" }),
    press: async () => {},
    scroll: async () => {},
    screenshot: async () => ({ data: "" }),
    close: async () => {},
    vnc: {
      scale: 2,
      openStream: async () => {
        throw new Error("no viewer in the wire fixtures");
      },
      resize: async () => {},
    },
    onDisconnect: () => {},
  };
  return createBrowserSessions({
    profilesDir: "/tmp/ta-android-wire-profiles",
    transport: async () => page,
  });
}

function terminal(): TerminalService {
  const row: TerminalSessionRow = {
    name: "ta-term-1" as TerminalSessionRow["name"],
    foreground: "bash",
    attached: false,
    createdAt: 1793946600,
  };
  return {
    status: async () => ({ kind: "ready" }),
    list: async () => ({ status: { kind: "ready" }, sessions: [row] }),
    create: async () => ({ ...row, name: "ta-term-2" as TerminalSessionRow["name"] }),
    kill: async () => {},
    has: async () => true,
    attach: async () => {
      throw new Error("no terminal socket in the wire fixtures");
    },
  };
}

async function recordLive(r: Recorder, botId: string): Promise<void> {
  vi.stubEnv("BROWSER_EXECUTABLE_PATH", "");
  resetVncTicketsForTests();
  const sessions = liveBrowser();
  setBrowserSessionsForTests(sessions);
  try {
    await sessions.acquire({ profile: "shared", tab: botId });
    await r.http("get-bots-id-browser", `/api/v1/bots/${botId}/browser`);
    await r.http("post-bots-id-browser-vnc-ticket", `/api/v1/bots/${botId}/browser/vnc-ticket`, {
      method: "POST",
    });
    await r.http("get-browser", "/api/v1/browser");
    await r.http("get-computer", "/api/v1/computer");
    await r.http("get-bots-id-computer", `/api/v1/bots/${botId}/computer`);
  } finally {
    await sessions.closeAll();
    setBrowserSessionsForTests(undefined);
  }
  setTerminalServiceForTests(terminal());
  try {
    await r.http("get-terminal-sessions", "/api/v1/terminal/sessions");
    await r.http("post-terminal-sessions", "/api/v1/terminal/sessions", {
      method: "POST",
      json: { cols: 80, rows: 24 },
    });
  } finally {
    setTerminalServiceForTests(undefined);
  }
}

async function recordOwnerTools(r: Recorder, steps: TraceStep[]): Promise<void> {
  await db
    .update(users)
    .set({ password: await hashPassword(PASSWORD) })
    .where(eq(users.email, "android-wire@example.com"));
  await r.http("get-notifications-status", "/api/v1/notifications/status");
  await db.insert(connections).values({
    id: "wire-docs",
    name: "Docs",
    slug: "docs",
    url: "https://docs.example.com/mcp",
    authType: "none",
    toolsCache: JSON.stringify([
      { name: "search", title: "Search", description: "Search the docs", readOnly: true },
    ]),
  });
  await r.http("get-connections", "/api/v1/connections");
  await r.http("get-connections-id", "/api/v1/connections/wire-docs");
  const stepUp = await r.http("post-vault-step-up", "/api/v1/vault/step-up", {
    method: "POST",
    json: { password: PASSWORD },
  });
  await r.http("post-vault-items", "/api/v1/vault/items", {
    method: "POST",
    json: {
      kind: "login",
      title: "Bank",
      urls: ["https://bank.example.com/login"],
      values: { username: "me@example.com", password: "hunter2" },
      policy: { handle: "bank" },
    },
  });
  await r.http("get-vault", "/api/v1/vault");
  await r.http("get-vault-items-handle", "/api/v1/vault/items/bank");
  await r.http("post-vault-items-handle-reveal", "/api/v1/vault/items/bank/reveal", {
    method: "POST",
    json: { field: "password", purpose: "reveal" },
    headers: { "X-Vault-Step-Up": (stepUp as { token: string }).token },
  });

  const form = new FormData();
  form.append("file", new File(["Pack the passports."], "notes.txt", { type: "text/plain" }));
  const response = await app.request("/api/v1/uploads", {
    method: "POST",
    body: form,
    headers: { authorization: `Bearer ${token}` },
  });
  const stored = (await response.json()) as { data: { ref: { uploadId: string } } };
  steps.push({
    http: "post-uploads",
    method: "POST",
    path: "/api/v1/uploads",
    status: response.status,
    body: stored,
  });
  const uploadId = stored.data.ref.uploadId;
  await until(async () => {
    const text = await send<{ status: string }>(`/uploads/${uploadId}/text?page=1`, "GET");
    return text.status === "ready" || text.status === "failed";
  }, "the upload's text was extracted");
  await r.http("get-uploads-id-text", `/api/v1/uploads/${uploadId}/text?page=1`);
}

function endpointsOf(routes: TestApp["routes"]): Array<{ method: string; path: string }> {
  const rows = new Map<string, { method: string; path: string }>();
  for (const { method, path } of routes) {
    if (method !== "ALL" && path.startsWith("/api/v1/"))
      rows.set(`${method} ${path}`, { method, path });
  }
  return [...rows].toSorted(([a], [b]) => a.localeCompare(b)).map(([, row]) => row);
}

const EVENT_LISTS = new Set(["get-code-threads-id-events", "get-code-events"]);

const SECRETS: Array<[RegExp, string]> = [
  [/ticket=[\w-]+/g, "ticket=<ticket>"],
  [/"token":"[^"]+"/g, '"token":"<token>"'],
  [/\b[0-9a-f]{40}\b/g, "<sha>"],
  [/\([0-9a-f]{7}\)/g, "(<sha>)"],
];

function scrub(steps: unknown, home: string): TraceStep[] {
  let text = JSON.stringify(steps).replaceAll(home, "/home/wire");
  for (const [pattern, mask] of SECRETS) text = text.replace(pattern, mask);
  return JSON.parse(text) as TraceStep[];
}

function fixturesOf({ steps, home }: { steps: TraceStep[]; home: string }): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const step of scrub(normalize(steps), home)) {
    if ("http" in step) {
      expect([200, 201], `${step.method} ${step.path}: ${JSON.stringify(step.body)}`).toContain(
        step.status,
      );
      out.set(step.http, (step.body as { data: unknown }).data);
    } else if ("sse" in step) {
      expect(step.frames.length, `frames from ${step.path}`).toBeGreaterThan(0);
      out.set(step.sse, EVENT_LISTS.has(step.sse) ? step.frames : step.frames[0]);
    }
  }
  return out;
}

describe("Android wire fixtures", () => {
  it("match what the server sends for each endpoint the app parses", async () => {
    const fixtures = fixturesOf(await record());
    fixtures.set("endpoints", endpointsOf(app.routes));
    const written = new Map(
      [...fixtures].map(([name, body]) => [`${name}.json`, `${JSON.stringify(body, null, 2)}\n`]),
    );
    if (UPDATE) {
      fs.rmSync(WIRE, { recursive: true, force: true });
      fs.mkdirSync(WIRE, { recursive: true });
      for (const [file, text] of written) fs.writeFileSync(path.join(WIRE, file), text);
      return;
    }
    const committed = fs.existsSync(WIRE) ? fs.readdirSync(WIRE).sort() : [];
    expect(committed, `The committed fixture files differ. ${RERUN}`).toEqual(
      [...written.keys()].sort(),
    );
    for (const [file, text] of written) {
      expect(
        text,
        `mobile/android/app/src/test/resources/wire/${file} differs from the server. ${RERUN}`,
      ).toBe(fs.readFileSync(path.join(WIRE, file), "utf8"));
    }
  }, 30_000);
});
