import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { bots, db, tasks } from "../../../../apps/web/src/server/db";
import * as service from "../../../../apps/web/src/core-plugins/tasks/server/tasks.service";
import { createTaskStore } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.store";
import { api, createTestApp } from "../../helpers";
import { authToken, createFakeRuntime, installFakeRuntime, resetAppTables } from "../../fixtures";

const CHAT = 5;

const store = createTaskStore();

describe("tasks module", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const fake = createFakeRuntime();
    fake.readChat.mockImplementation((async () => ({
      messages: [{ role: "user", text: "please" }],
    })) as never);
    installFakeRuntime(fake);
    await resetAppTables();
    await db.insert(bots).values({ name: "Bot", modelId: "m1", conversationId: String(CHAT) });
  });
  afterEach(resetAppTables);

  it("creates once per source key: a replayed tool call returns the same task", async () => {
    const first = await store.create(CHAT, { title: "Ship it", idempotencyKey: "tool-call-1" });
    const again = await store.create(CHAT, { title: "Ship it", idempotencyKey: "tool-call-1" });
    expect(again.id).toBe(first.id);
    expect(await service.listTasks()).toHaveLength(1);
    expect((await service.findTask(first.id))?.title).toBe("Ship it");
  });

  it("returns the same task when two creates race on one source key", async () => {
    const [a, b] = await Promise.all([
      service.createTask({ title: "Race A", sourceKey: "race-key" }),
      service.createTask({ title: "Race B", sourceKey: "race-key" }),
    ]);
    expect(b.id).toBe(a.id);
    const rows = await db.select().from(tasks).where(eq(tasks.sourceKey, "race-key"));
    expect(rows).toHaveLength(1);
  });

  it("keeps a trouble task started, whenever the owner starts it while its schedule goes wrong again", async () => {
    const trouble = {
      routineId: "r1",
      routineName: "Morning",
      botId: (await db.query.bots.findFirst())!.id,
      reason: "No reply",
    };
    const { id } = await service.openRoutineTrouble(trouble);

    for (let ticks = 0; ticks < 20; ticks += 1) {
      await service.updateTask(id, { status: "todo" });
      const again = service.openRoutineTrouble(trouble);
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
      await service.updateTask(id, { status: "in_progress" });
      await again;
      expect((await service.findTask(id))?.status, `after ${ticks} ticks`).toBe("in_progress");
    }
  });

  it("gives done its completion time and reopening clears it, whichever side writes", async () => {
    const task = await service.createTask({
      title: "Review",
      description: "",
      status: "todo",
      priority: "medium",
    });
    const done = await store.update(CHAT, task.id, { status: "done" });
    expect(done?.completedAt).toEqual(expect.any(String));
    vi.setSystemTime(Date.now() + 60_000);
    const again = await store.update(CHAT, task.id, { status: "done" });
    expect(again?.completedAt).toBe(done?.completedAt);
    const reopened = await service.updateTask(task.id, { status: "todo" });
    expect(reopened?.completedAt).toBeNull();
    const created = await service.createTask({
      title: "Already",
      description: "",
      status: "done",
      priority: "low",
    });
    expect(created.completedAt).toBeInstanceOf(Date);
  });

  it("says when a task is gone: undefined to the tool, 404 to the page", async () => {
    expect(await store.update(CHAT, "missing", { title: "x" })).toBeUndefined();
    expect(await store.remove(CHAT, "missing")).toBe(false);
    const token = await authToken("tasks-owner@example.com", 991_302);
    const app = createTestApp();
    const patched = await api(app, "/api/v1/tasks/missing", {
      method: "PATCH",
      json: { title: "x" },
      token,
    });
    expect(patched.status).toBe(404);
    const removed = await api(app, "/api/v1/tasks/missing", { method: "DELETE", token });
    expect(removed.status).toBe(404);
  });

  it("filters the tool's list by status and maps dates to ISO strings", async () => {
    await store.create(CHAT, {
      title: "A",
      dueAt: "2026-11-02T09:00:00.000Z",
      idempotencyKey: "a",
    });
    const b = await store.create(CHAT, { title: "B", idempotencyKey: "b" });
    await store.update(CHAT, b.id, { status: "done" });
    const todo = await store.list(CHAT, { status: "todo" });
    expect(todo.map((t) => [t.title, t.dueAt])).toEqual([["A", "2026-11-02T09:00:00.000Z"]]);
    expect(await store.list(CHAT)).toHaveLength(2);
  });

  it("tells other tabs and the phone when the owner or a bot edits a task", async () => {
    const token = await authToken("tasks-owner@example.com", 991_302);
    const app = createTestApp();
    let told = 0;
    const off = service.onTasksChanged(() => {
      told += 1;
    });
    try {
      const made = await api<{ id: string }>(app, "/api/v1/tasks", {
        method: "POST",
        json: { title: "Pay rent" },
        token,
      });
      expect(made.status).toBe(200);
      expect(told).toBe(1);
      const id = made.body.data!.id;

      const renamed = await api(app, `/api/v1/tasks/${id}`, {
        method: "PATCH",
        json: { title: "Pay the rent" },
        token,
      });
      expect(renamed.status).toBe(200);
      expect(told).toBe(2);

      await store.update(CHAT, id, { status: "done" });
      expect(told).toBe(3);

      const removed = await api(app, `/api/v1/tasks/${id}`, { method: "DELETE", token });
      expect(removed.status).toBe(200);
      expect(told).toBe(4);
    } finally {
      off();
    }
  });
});
