import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { bots, db, routineRuns, routines } from "../../../apps/web/src/server/db";
import { setRoutinesHost } from "../../../apps/web/src/core-plugins/routines/server/routines.tick";
import { api, createTestApp, type TestApp } from "../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  seedBot as seedBotRow,
  seedRoutineRun,
  spyOnRuntime,
  type SpiedRuntime,
} from "../fixtures";
import { futureIso } from "../../test-clock";

const token = await authToken("routines-test@example.com");

type Routine = Record<string, unknown> & { id: string; botId: string };

async function routineRow(id: string) {
  return db.query.routines.findFirst({ where: eq(routines.id, id) });
}

const seedBot = async () => (await seedBotRow({ name: "Helper" })).id;

async function botConversation(botId: string): Promise<number> {
  return Number((await db.query.bots.findFirst({ where: eq(bots.id, botId) }))!.conversationId);
}
const cronPayload = {
  botId: "",
  name: "weekday-digest",
  prompt: "Summarize HN, only new things.",
  schedule: { kind: "cron", expr: "0 9 * * 1-5" },
};

async function createRoutine(app: TestApp, overrides: Record<string, unknown> = {}) {
  const botId = await seedBot();
  const response = await api<Routine>(app, "/api/v1/routines", {
    method: "POST",
    json: { ...cronPayload, botId, ...overrides },
    token,
  });
  expect(response.status).toBe(201);
  return response.body.data!;
}

const clearTables = resetAppTables;

describe("Routines API routes", () => {
  let app: TestApp;
  let runtime: SpiedRuntime;
  let agent: Awaited<ReturnType<typeof openAppRuntime>>;

  beforeEach(async () => {
    vi.clearAllMocks();
    agent = await openAppRuntime();
    runtime = spyOnRuntime(agent);
    app = createTestApp();
    await clearTables();
  });

  afterEach(async () => {
    setRoutinesHost(undefined);
    await clearTables();
    await closeAppRuntime();
  });

  it("requires authentication", async () => {
    const response = await api(app, "/api/v1/routines");
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ success: false });
  });

  it("creates an armed routine with its next run slot", async () => {
    const before = Date.now();
    const routine = await createRoutine(app);
    expect(routine).toMatchObject({
      name: "weekday-digest",
      enabled: true,
      scheduleDescription: expect.stringContaining("Monday through Friday"),
    });
    expect(routine.nextFireTimes).toHaveLength(3);
    const row = await routineRow(routine.id);
    expect(row?.nextRunAt).toBeInstanceOf(Date);
    expect(row!.nextRunAt!.getTime()).toBeGreaterThan(before);
    expect(await db.$count(routineRuns)).toBe(0);
  });

  it("creates a disabled routine without a slot", async () => {
    const routine = await createRoutine(app, { enabled: false });
    expect(routine.enabled).toBe(false);
    expect((await routineRow(routine.id))?.nextRunAt).toBeNull();
  });

  it("lists routines with next run and description", async () => {
    await createRoutine(app);
    const response = await api<Record<string, unknown>[]>(app, "/api/v1/routines", { token });
    expect(response.status).toBe(200);
    const list = response.body.data!;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "weekday-digest", botName: "Helper" });
    expect(list[0]!.nextRunAt).toBeTruthy();
  });

  it("rejects invalid schedules with 400", async () => {
    const botId = await seedBot();
    const cases = [
      { schedule: { kind: "interval", minutes: 5 } },
      { schedule: { kind: "cron", expr: "garbage" } },
      { schedule: { kind: "cron", expr: "0 30 9 * * *" } },
      { schedule: { kind: "once", at: "2026-11-01T09:00:00" } },
      { prompt: "" },
      { name: "x".repeat(81) },
      { botId: "does-not-exist" },
    ];
    for (const overrides of cases) {
      const response = await api(app, "/api/v1/routines", {
        method: "POST",
        json: { ...cronPayload, botId, ...overrides },
        token,
      });
      expect(response.status).toBe(400);
    }
    expect(await db.$count(routines)).toBe(0);
  });

  it("patches name without moving the slot, and a schedule change re-arms", async () => {
    const routine = await createRoutine(app);
    const firstSlot = (await routineRow(routine.id))?.nextRunAt;

    const renamed = await api<Routine>(app, `/api/v1/routines/${routine.id}`, {
      method: "PATCH",
      json: { name: "renamed" },
      token,
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.data!.name).toBe("renamed");
    expect((await routineRow(routine.id))?.nextRunAt).toEqual(firstSlot);

    const before = Date.now();
    const rescheduled = await api<Routine>(app, `/api/v1/routines/${routine.id}`, {
      method: "PATCH",
      json: { schedule: { kind: "interval", minutes: 60 } },
      token,
    });
    expect(rescheduled.status).toBe(200);
    expect(rescheduled.body.data!.scheduleDescription).toBe("Every hour");
    const slot = (await routineRow(routine.id))!.nextRunAt!.getTime();
    expect(slot).toBeGreaterThan(before);
    expect(slot).toBeLessThanOrEqual(before + 61 * 60_000);
  });

  it("a schedule edit on a paused routine stays paused", async () => {
    const routine = await createRoutine(app);
    expect(
      (await api(app, `/api/v1/routines/${routine.id}/pause`, { method: "POST", token })).status,
    ).toBe(200);

    const edited = await api<Routine>(app, `/api/v1/routines/${routine.id}`, {
      method: "PATCH",
      json: { schedule: { kind: "interval", minutes: 90 } },
      token,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.data!.enabled).toBe(false);
    expect((await routineRow(routine.id))?.nextRunAt).toBeNull();
  });

  it("pause clears the slot; resume re-arms from now", async () => {
    const routine = await createRoutine(app);
    const paused = await api<Routine>(app, `/api/v1/routines/${routine.id}/pause`, {
      method: "POST",
      token,
    });
    expect(paused.status).toBe(200);
    expect(paused.body.data!.enabled).toBe(false);
    expect((await routineRow(routine.id))?.nextRunAt).toBeNull();

    const resumed = await api<Routine>(app, `/api/v1/routines/${routine.id}/resume`, {
      method: "POST",
      token,
    });
    expect(resumed.status).toBe(200);
    expect(resumed.body.data!.enabled).toBe(true);
    expect((await routineRow(routine.id))?.nextRunAt).toBeInstanceOf(Date);
  });

  it("deleting removes the routine and cascades runs", async () => {
    const routine = await createRoutine(app);
    const deleted = await api(app, `/api/v1/routines/${routine.id}`, { method: "DELETE", token });
    expect(deleted.status).toBe(200);
    expect(await routineRow(routine.id)).toBeUndefined();
    expect(await db.$count(routineRuns)).toBe(0);
  });

  it("run-now posts a say routine into the bot chat without archiving a future once routine", async () => {
    const posts: unknown[] = [];
    setRoutinesHost({
      runtime: agent,
      channel: {
        send: async () => ({ conversationId: 1 }),
        post: async (post) => {
          posts.push(post);
          return { conversationId: 1 };
        },
        startUnattended: async () => ({ conversationId: 2 }),
      },
    });
    const routine = await createRoutine(app, {
      action: "say",
      prompt: "Stretch your legs.",
      schedule: { kind: "once", at: futureIso(25) },
    });

    const response = await api<{ runId: string }>(app, `/api/v1/routines/${routine.id}/run`, {
      method: "POST",
      token,
    });
    expect(response.status).toBe(200);
    const run = await db.query.routineRuns.findFirst({
      where: eq(routineRuns.id, response.body.data!.runId),
    });
    expect(run).toMatchObject({ status: "delivered", trigger: "manual" });
    expect(posts).toHaveLength(1);
    expect(JSON.stringify(posts[0])).toContain("Stretch your legs.");
    const row = await routineRow(routine.id);
    expect(row?.enabled).toBe(true);
    expect(row?.nextRunAt).toBeInstanceOf(Date);
  });

  it("moving a routine to another bot stops its running conversation", async () => {
    const botId = await seedBot();
    const routine = await seedRoutineRun(
      { botId, name: "digest", prompt: "p", schedule: { kind: "cron", expr: "0 9 * * *" } },
      41,
    );
    const other = await seedBotRow({ name: "Other" });
    const moved = await api(app, `/api/v1/routines/${routine.id}`, {
      method: "PATCH",
      json: { botId: other.id },
      token,
    });
    expect(moved.status).toBe(200);
    expect(runtime.abort).toHaveBeenCalledWith(41);
    expect(
      await db.query.routineRuns.findFirst({ where: eq(routineRuns.routineId, routine.id) }),
    ).toMatchObject({ status: "cancelled", error: "Moved to another bot" });
  });

  it("deleting a routine stops its running conversation but not the bot chat", async () => {
    const botId = await seedBot();
    const routine = await seedRoutineRun(
      { botId, name: "digest", prompt: "p", schedule: { kind: "cron", expr: "0 9 * * *" } },
      42,
    );
    expect(
      (await api(app, `/api/v1/routines/${routine.id}`, { method: "DELETE", token })).status,
    ).toBe(200);
    expect(runtime.abort).toHaveBeenCalledWith(42);
    expect(runtime.abort).not.toHaveBeenCalledWith(await botConversation(botId));
  });

  it("deleting a bot stops its routines' running conversations too", async () => {
    const botId = await seedBot();
    await seedRoutineRun(
      { botId, name: "digest", prompt: "p", schedule: { kind: "cron", expr: "0 9 * * *" } },
      43,
    );
    const chat = await botConversation(botId);
    expect((await api(app, `/api/v1/bots/${botId}`, { method: "DELETE", token })).status).toBe(200);
    expect(runtime.abort.mock.calls.map(([ref]) => ref)).toEqual([chat, 43]);
  });

  it("lists a routine's runs and the recent runs feed", async () => {
    const botId = await seedBot();
    const [routine] = await db
      .insert(routines)
      .values({
        botId,
        name: "digest",
        prompt: "p",
        schedule: { kind: "cron", expr: "0 9 * * *" },
        enabled: false,
      })
      .returning();
    await db.insert(routineRuns).values({
      routineId: routine!.id,
      scheduledFor: new Date("2026-10-20T03:30:00Z"),
      status: "delivered",
      requestId: "routine:x:2026-10-20T03:30:00.000Z",
      startedAt: new Date(),
      output: "Digest ready.",
    });
    const mine = await api<{ runs: unknown[] }>(app, `/api/v1/routines/${routine!.id}/runs`, {
      token,
    });
    expect(mine.status).toBe(200);
    expect(mine.body.data!.runs).toHaveLength(1);

    const recent = await api<{ runs: Record<string, unknown>[] }>(
      app,
      "/api/v1/routines/runs/recent",
      { token },
    );
    expect(recent.status).toBe(200);
    const runs = recent.body.data!.runs;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      routineName: "digest",
      botName: "Helper",
      status: "delivered",
    });
  });

  it("404s unknown routines and 400s an empty patch", async () => {
    expect((await api(app, "/api/v1/routines/nope", { token })).status).toBe(404);
    expect(
      (
        await api(app, "/api/v1/routines/nope", {
          method: "PATCH",
          json: { name: "x" },
          token,
        })
      ).status,
    ).toBe(404);
    const routine = await createRoutine(app);
    expect(
      (
        await api(app, `/api/v1/routines/${routine.id}`, {
          method: "PATCH",
          json: {},
          token,
        })
      ).status,
    ).toBe(400);
  });
});
