import fs from "node:fs";
import path from "node:path";
import { runTick } from "@groot/jobs/server/tick";
import { notificationService } from "@groot/core/notification/notification.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { TranscriptItem } from "@tiny-agents/code/contracts";
import { api, createTestApp, type TestApp } from "../helpers";
import { codeProjects, db } from "../../../apps/web/src/server/db";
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
import { createRecorder, normalize, type TraceStep } from "../golden/recorder";

const WIRE = path.join(import.meta.dirname, "../../../mobile/android/app/src/test/resources/wire");
const UPDATE = process.env.MOBILE_FIXTURES_UPDATE === "1";
const RERUN = "Run pnpm mobile:fixtures to rewrite them, then fix the Android parser it breaks.";

const app = createTestApp();
let token = "";
let stopSettled: () => Promise<void> = async () => {};
let fake: FakeHarness;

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

async function record(): Promise<TraceStep[]> {
  const { recorder: r, steps } = createRecorder(app, () => token);
  const bot = await send<{ id: string }>("/bots", "POST", { ...BOT, name: "Echo" });
  const pinned = await send<{ id: string }>("/bots", "POST", { ...BOT, name: "Pinned" });
  await send(`/bots/${pinned.id}/pin`, "POST", { pinned: true });
  await chat(bot.id, "wire-turn-0001", "first");
  await send(`/bots/${bot.id}/reset`, "POST");
  await chat(bot.id, "wire-turn-0002", "hello");
  await send(`/bots/${bot.id}/memories`, "POST", {
    text: "Prefers window seats",
    category: "preference",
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
  await r.http("get-bots-id-memories", `${base}/memories?includeArchived=true`);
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
  return steps;
}

function endpointsOf(routes: TestApp["routes"]): Array<{ method: string; path: string }> {
  const rows = new Map<string, { method: string; path: string }>();
  for (const { method, path } of routes) {
    if (method !== "ALL" && path.startsWith("/api/v1/"))
      rows.set(`${method} ${path}`, { method, path });
  }
  return [...rows].toSorted(([a], [b]) => a.localeCompare(b)).map(([, row]) => row);
}

function fixturesOf(steps: TraceStep[]): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const step of normalize(steps) as TraceStep[]) {
    if ("http" in step) {
      expect(step.status, `${step.method} ${step.path}`).toBe(200);
      out.set(step.http, (step.body as { data: unknown }).data);
    } else if ("sse" in step) {
      expect(step.frames.length, `frames from ${step.path}`).toBeGreaterThan(0);
      out.set(step.sse, step.sse === "get-code-threads-id-events" ? step.frames : step.frames[0]);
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
