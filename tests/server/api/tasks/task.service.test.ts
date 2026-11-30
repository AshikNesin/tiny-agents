import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { bots, db, tasks } from "../../../../apps/web/src/server/db";
import * as service from "../../../../apps/web/src/server/api/tasks/tasks.service";
import { createTaskStore } from "../../../../apps/web/src/server/api/tasks/tasks.store";
import { createFakeRuntime, installFakeRuntime, resetAppTables } from "../../fixtures";

const CHAT = 5;

const store = createTaskStore(() => ({
  readChat: async () => ({ messages: [{ role: "user", text: "please" }] }) as never,
}));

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

  it("gives done its completion time and reopening clears it, whichever side writes", async () => {
    const task = await service.create({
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
    const reopened = await service.update(task.id, { status: "todo" });
    expect(reopened.completedAt).toBeNull();
    const created = await service.create({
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
    await expect(service.update("missing", { title: "x" })).rejects.toMatchObject({
      output: { statusCode: 404 },
    });
    await expect(service.remove("missing")).rejects.toMatchObject({
      output: { statusCode: 404 },
    });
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
});
