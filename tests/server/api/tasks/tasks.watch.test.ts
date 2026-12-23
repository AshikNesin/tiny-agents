import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { botSelfStarts, db, tasks } from "../../../../apps/web/src/server/db";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import { checkIn } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.checkin";
import { tickWatches } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.watch";
import { tasksHost } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.host";
import { submitToBot } from "../../../../apps/web/src/server/api/bots/bots.conversation";
import type {
  Task,
  TaskHandOver,
  TaskThread,
} from "../../../../apps/web/src/core-plugins/tasks/contract";
import { api, createTestApp, type TestApp } from "../../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  startTestSettled,
  TEST_MODEL,
  until,
} from "../../fixtures";

const token = await authToken("watch-owner@example.com", 991_402);
const MORNING = new Date("2026-12-14T09:00:00Z");
const NOON = new Date("2026-12-14T12:00:00Z");
const AFTERNOON = new Date("2026-12-14T15:00:00Z");
const EVENING = new Date("2026-12-14T18:00:00Z");
const FOUND = "Invoice from Acme arrived\nIt is for 420 pounds, due Friday.";

let app: TestApp;
let stop: (() => Promise<void>) | undefined;
let look: string;

async function open(suggestion?: string) {
  look = "NOTHING NEW";
  const runtime = await openAppRuntime({
    reply: (text) =>
      text.startsWith("Check-in:")
        ? look
        : text.startsWith("Take a first look")
          ? "Two invoices are in the inbox."
          : `Did: ${text}`,
  });
  await resetAppTables();
  const sideCaller: SideCaller = { complete: async () => suggestion };
  stop = startTestSettled(runtime, { plugins: ["tasks"], sideCaller });
  app = createTestApp();
}

afterEach(async () => {
  await stop?.();
  stop = undefined;
  await closeAppRuntime();
});

const call = <T>(path: string, init: { method?: string; json?: unknown } = {}) =>
  api<T>(app, `/api/v1${path}`, { ...init, token });

async function bot(name: string, autonomy: "ask" | "look" | "prepare" = "ask") {
  const made = await call<{ id: string }>("/bots", {
    method: "POST",
    json: { name, modelId: TEST_MODEL, autonomy },
  });
  expect(made.status).toBe(201);
  return made.body.data!.id;
}

const listed = async () => (await call<Task[]>("/tasks")).body.data!;
const lastReply = async (id: string) =>
  (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!.messages.at(-1)?.text;

async function watch(botId: string): Promise<string> {
  const handed = await call<TaskHandOver>("/tasks/hand-over", {
    method: "POST",
    json: { text: "New invoices in the books inbox", botId, watch: true },
  });
  expect(handed.status).toBe(201);
  const id = handed.body.data!.task.id;
  await until(async () => (await listed())[0]?.state === "waiting", "the first look to finish");
  await db.update(tasks).set({ createdAt: MORNING }).where(eq(tasks.id, id));
  return id;
}

describe("a watch", () => {
  it("takes a first look, then waits for its next one without reporting a finding", async () => {
    await open();
    await watch(await bot("Books"));

    expect(await listed()).toMatchObject([
      {
        title: "New invoices in the books inbox",
        origin: "watch",
        state: "waiting",
        waitingFor: "its next look",
        result: "Two invoices are in the inbox.",
      },
    ]);
  });

  it("looks once per check-in time and stays quiet when nothing is new", async () => {
    await open();
    const id = await watch(await bot("Books"));

    expect(await tickWatches(tasksHost(), NOON, "UTC")).toBe(1);
    await until(async () => (await lastReply(id)) === "NOTHING NEW", "the look to finish");
    await until(async () => (await listed())[0]?.state === "waiting", "the watch to wait again");

    expect(await listed()).toHaveLength(1);
    expect((await listed())[0]).toMatchObject({ result: "Two invoices are in the inbox." });
    expect(await tickWatches(tasksHost(), NOON, "UTC")).toBe(0);
  });

  it("puts what it found on Home once, for the owner to start or dismiss", async () => {
    await open();
    const id = await watch(await bot("Books"));
    look = FOUND;

    await tickWatches(tasksHost(), NOON, "UTC");
    const found = await until(async () => {
      const rows = await listed();
      return rows.length === 2 ? rows.find((row) => row.id !== id) : undefined;
    }, "the finding to show");
    expect(found).toMatchObject({
      title: "Invoice from Acme arrived",
      description: "It is for 420 pounds, due Friday.",
      origin: "bot",
      state: "suggested",
      bot: { name: "Books" },
    });

    await until(async () => (await listed()).find((row) => row.id === id)?.state === "waiting", "");
    await tickWatches(tasksHost(), AFTERNOON, "UTC");
    await until(
      async () =>
        (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!.messages.filter(
          (message) => message.text === FOUND,
        ).length === 2,
      "the second look to finish",
    );
    expect(await listed()).toHaveLength(2);
  });

  it("looks at once when its webhook URL is called, at most once a minute", async () => {
    await open();
    const id = await watch(await bot("Books"));
    look = FOUND;
    const made = await call<{ url: string }>(`/tasks/${id}/hook`, { method: "POST" });
    expect(made.status).toBe(200);
    const path = new URL(made.body.data!.url).pathname;
    expect(path).toMatch(/^\/api\/v1\/watches\/hooks\/[\w-]{32}$/);
    const deliver = (body: string) => api<{ fired: boolean }>(app, path, { method: "POST", body });

    const first = await deliver('{"subject":"Invoice from Acme"}');
    expect(first.status).toBe(202);
    expect(first.body.data).toEqual({ fired: true });
    await until(
      async () => (await listed()).some((row) => row.title === "Invoice from Acme arrived"),
      "the finding to show",
    );
    const asked = (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!.messages.filter(
      (message) => message.role === "user",
    );
    expect(asked.map(({ text, watch }) => ({ text, watch }))).toEqual([
      { text: "New invoices in the books inbox", watch: undefined },
      { text: "", watch: { kind: "hook", body: '{"subject":"Invoice from Acme"}' } },
    ]);

    expect((await deliver("again")).body.data).toEqual({ fired: false });
    expect((await api(app, "/api/v1/watches/hooks/nope", { method: "POST" })).status).toBe(404);
  });

  it("shows a look asked in older words as a look, not as the prompt", async () => {
    await open();
    const botId = await bot("Books");
    const id = await watch(botId);
    const [row] = await db.select().from(tasks).where(eq(tasks.id, id));
    await submitToBot(
      botId,
      { requestId: `task:${id}:look:1765700000000`, text: "Check-in: look again, older wording." },
      tasksHost().runtime,
      { ownConversationId: row!.conversationId! },
    );
    await until(async () => (await lastReply(id)) === "NOTHING NEW", "the look to finish");

    const asked = (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!.messages.filter(
      (message) => message.role === "user",
    );
    expect(asked.map(({ text, watch }) => ({ text, watch }))).toEqual([
      { text: "New invoices in the books inbox", watch: undefined },
      { text: "", watch: { kind: "look" } },
    ]);
  });

  it("says whether a webhook URL exists without making a new one", async () => {
    await open();
    const id = await watch(await bot("Books"));
    const state = async () => (await call(`/tasks/${id}/hook`)).body.data;
    expect(await state()).toEqual({ exists: false, madeAt: null });

    const made = await call<{ url: string; madeAt: string }>(`/tasks/${id}/hook`, {
      method: "POST",
    });

    expect(made.body.data!.madeAt).toBe("2026-11-06T06:30:00.000Z");
    expect(await state()).toEqual({ exists: true, madeAt: "2026-11-06T06:30:00.000Z" });
    expect(await state()).toEqual({ exists: true, madeAt: "2026-11-06T06:30:00.000Z" });
    const path = new URL(made.body.data!.url).pathname;
    expect((await api(app, path, { method: "POST", body: "ping" })).status).toBe(202);
  });

  it("gives a webhook URL only to a watch", async () => {
    await open();
    const made = await call<Task>("/tasks", { method: "POST", json: { title: "Buy milk" } });

    const hook = await call(`/tasks/${made.body.data!.id}/hook`, { method: "POST" });
    const state = await call(`/tasks/${made.body.data!.id}/hook`);

    expect([hook.status, state.status]).toEqual([409, 409]);
  });

  it("keeps a long one-line finding whole under its shortened title", async () => {
    await open();
    const id = await watch(await bot("Books"));
    look = `The Acme invoice arrived ${"and it is larger than the last one ".repeat(6)}so check it.`;

    await tickWatches(tasksHost(), NOON, "UTC");
    const found = await until(async () => {
      const rows = await listed();
      return rows.length === 2 ? rows.find((row) => row.id !== id) : undefined;
    }, "the finding to show");

    expect(found.title.endsWith("…")).toBe(true);
    expect(found.description).toBe(look);
  });

  it("stops looking once the owner marks it done", async () => {
    await open();
    const id = await watch(await bot("Books"));
    await call(`/tasks/${id}`, { method: "PATCH", json: { status: "done" } });

    expect(await tickWatches(tasksHost(), NOON, "UTC")).toBe(0);
  });
});

describe("the daily limit on turns bots start themselves", () => {
  const spend = async (botId: string, count: number) =>
    db
      .insert(botSelfStarts)
      .values(
        Array.from({ length: count }, () => ({ botId, kind: "look" as const, createdAt: MORNING })),
      );

  it("skips a watch's look once twenty turns were started today, and looks again tomorrow", async () => {
    await open();
    const botId = await bot("Books");
    await watch(botId);
    await spend(botId, 20);

    expect(await tickWatches(tasksHost(), NOON, "UTC")).toBe(0);
    expect(await tickWatches(tasksHost(), new Date("2026-12-15T12:00:00Z"), "UTC")).toBe(1);
  });

  it("follows the limit the owner set, and refuses one that is not a number", async () => {
    await open();
    const botId = await bot("Books");
    await watch(botId);
    await spend(botId, 3);

    const saved = await call("/options/selfStartsPerDay", { method: "PUT", json: { value: "3" } });
    expect(saved.status).toBe(200);
    expect(await tickWatches(tasksHost(), NOON, "UTC")).toBe(0);

    const refused = await call("/options/selfStartsPerDay", {
      method: "PUT",
      json: { value: "lots" },
    });
    expect(refused.status).toBe(400);
    await call("/options/selfStartsPerDay", { method: "PUT", json: { value: "" } });
    expect(await tickWatches(tasksHost(), NOON, "UTC")).toBe(1);
  });

  it("counts each look it starts", async () => {
    await open();
    const botId = await bot("Books");
    await watch(botId);
    await spend(botId, 19);

    expect(await tickWatches(tasksHost(), NOON, "UTC")).toBe(1);
    expect(await db.$count(botSelfStarts)).toBe(20);
  });

  it("leaves a suggestion for the owner to start instead of starting it", async () => {
    await open("SUGGEST: Draft the launch post\nWHY: You asked and it is not done.\nFROM: 1");
    const botId = await bot("Marketing", "prepare");
    await spend(botId, 20);
    const row = (await db.query.bots.findFirst({ where: (b, { eq: is }) => is(b.id, botId) }))!;
    const sent = await call(`/bots/${botId}/messages`, {
      method: "POST",
      json: { requestId: "self-start-limit-ask", text: "Draft the launch post sometime" },
    });
    expect(sent.status).toBeLessThan(300);
    await until(async () => {
      const chat = await tasksHost().runtime.readChat(Number(row.conversationId));
      return !chat.busy && chat.messages.at(-1)?.role === "assistant";
    }, "the bot to answer in its chat");

    await checkIn(tasksHost(), { ...row, autonomy: "prepare" }, EVENING, "UTC");

    expect(await listed()).toMatchObject([{ title: "Draft the launch post", state: "suggested" }]);
  });
});
