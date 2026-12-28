import fs from "node:fs";
import path from "node:path";
import { runTick } from "@groot/jobs/server/tick";
import { notificationService } from "@groot/core/notification/notification.service";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { api, createTestApp, type TestApp } from "../helpers";
import { bots, connections, db, users } from "../../../apps/web/src/server/db";
import { artifactStore } from "../../../apps/web/src/core-plugins/artifacts/server/artifacts.store";
import { registerRoutineJobs } from "../../../apps/web/src/core-plugins/routines/server/routines.tick";
import { allNotificationEvents } from "../../../apps/web/src/server/api/notifications/notifications.list";
import {
  authToken,
  closeAppRuntime,
  startTestSettled,
  openAppRuntime,
  resetAppTables,
  TEST_MODEL,
  until,
} from "../fixtures";
import { useFreshTestDatabase } from "../fixtures/test-db";
import type { ConnectionStatus } from "../../../apps/web/src/core-plugins/connections/contract";
import type { TaskWait } from "../../../apps/web/src/core-plugins/tasks/contract";
import type { TerminalStatusWire } from "../../../apps/web/src/core-plugins/terminal/contract";
import { routineRunLabels } from "../../../apps/web/src/shared/machines/routine-run";
import {
  askLabels,
  taskPhaseLabels,
  type TaskOrigin,
} from "../../../apps/web/src/shared/task-state";
import type {
  ChatMessage,
  ChatMessageStatus,
  ChatToolStatus,
} from "../../../packages/agent/src/types";
import type { ChannelState } from "../../../packages/core/src/notification/notification.service";
import { createRecorder, normalize, type Recorder, type TraceStep } from "../golden/recorder";
import { eq } from "drizzle-orm";
import { hashPassword } from "@groot/core/utils/password.utils";
import { setBrowserSessionsForTests } from "../../../apps/web/src/server/api/live/browser.sessions";
import { resetVncTicketsForTests } from "../../../apps/web/src/core-plugins/browser/server/browser.vnc";
import { setTerminalServiceForTests } from "../../../apps/web/src/core-plugins/terminal/server/terminal.instance";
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

beforeEach(async () => {
  vi.stubEnv("SANDBOX_HOST", "sandbox.example.com");
  vi.stubEnv("SANDBOX_USER", "exedev");
  await useFreshTestDatabase();
  token = await authToken("android-wire@example.com");
  const runtime = await openAppRuntime();
  stopSettled = startTestSettled(runtime);
  registerRoutineJobs();
  notificationService.defineEvents(allNotificationEvents());
  await resetAppTables();
});
afterEach(async () => {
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
    return runs[0] && runs[0].status !== "running";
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
  await r.sse("get-events", "/api/v1/events", (f) => f.length > 0);
  await recordLive(r, bot.id);
  await recordOwnerTools(r, steps);
  const [artifact] = (await r.http("get-artifacts", "/api/v1/artifacts")) as Array<{ id: string }>;
  await r.http("get-bots-id-artifacts-artifactid", `${base}/artifacts/${artifact!.id}`);
  await r.http(
    "get-bots-id-artifacts-artifactid-versions-seq",
    `${base}/artifacts/${artifact!.id}/versions/1`,
  );
  return steps;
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

const SECRETS: Array<[RegExp, string]> = [
  [/ticket=[\w-]+/g, "ticket=<ticket>"],
  [/"token":"[^"]+"/g, '"token":"<token>"'],
  [/\b[0-9a-f]{40}\b/g, "<sha>"],
  [/\([0-9a-f]{7}\)/g, "(<sha>)"],
];

function scrub(steps: unknown): TraceStep[] {
  let text = JSON.stringify(steps);
  for (const [pattern, mask] of SECRETS) text = text.replace(pattern, mask);
  return JSON.parse(text) as TraceStep[];
}

function fixturesOf(steps: TraceStep[]): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const step of scrub(normalize(steps))) {
    if ("http" in step) {
      expect([200, 201], `${step.method} ${step.path}: ${JSON.stringify(step.body)}`).toContain(
        step.status,
      );
      out.set(step.http, (step.body as { data: unknown }).data);
    } else if ("sse" in step) {
      expect(step.frames.length, `frames from ${step.path}`).toBeGreaterThan(0);
      out.set(step.sse, step.frames[0]);
    }
  }
  return out;
}

const every = <T extends string>(values: Record<T, true>) => Object.keys(values);

const ENUMS = {
  messageRole: every<ChatMessage["role"]>({ user: true, assistant: true, marker: true }),
  messageStatus: every<ChatMessageStatus>({
    done: true,
    streaming: true,
    stopped: true,
    error: true,
    unanswered: true,
  }),
  toolStatus: every<ChatToolStatus>({
    pending: true,
    running: true,
    awaiting_approval: true,
    awaiting_answer: true,
    done: true,
    error: true,
    awaiting_credentials: true,
    awaiting_takeover: true,
    denied: true,
    expired: true,
    interrupted: true,
    aborted: true,
  }),
  routineRunStatus: Object.keys(routineRunLabels),
  taskPhase: Object.keys(taskPhaseLabels),
  taskAsk: Object.keys(askLabels),
  taskOrigin: every<TaskOrigin>({
    you: true,
    bot: true,
    suggestion: true,
    schedule: true,
    watch: true,
  }),
  taskWait: every<TaskWait["kind"]>({ approval: true, question: true }),
  connectionStatus: every<ConnectionStatus>({
    connecting: true,
    connected: true,
    error: true,
    needs_auth: true,
  }),
  pushoverState: every<ChannelState>({
    not_configured: true,
    unknown: true,
    connected: true,
    invalid_credentials: true,
    over_quota: true,
  }),
  terminalStatus: every<TerminalStatusWire["kind"]>({
    ready: true,
    unconfigured: true,
    unreachable: true,
    "tmux-missing": true,
  }),
};

describe("Android wire fixtures", () => {
  it("match what the server sends for each endpoint the app parses", async () => {
    const fixtures = fixturesOf(await record());
    fixtures.set("endpoints", endpointsOf(app.routes));
    fixtures.set("enums", ENUMS);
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
