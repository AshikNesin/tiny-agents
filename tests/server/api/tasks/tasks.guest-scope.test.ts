import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { users } from "@groot/core/database/schema";
import { botGuests, bots, db, routines, tasks } from "../../../../apps/web/src/server/db";
import { createTaskStore } from "../../../../apps/web/src/server/api/tasks/tasks.store";
import { createFakeRuntime, installFakeRuntime, resetAppTables } from "../../fixtures";

const CHAT = 21;
const OTHER_CHAT = 22;
const ROUTINE_CONVERSATION = 70;

let latest: { text: string; peer?: unknown } = { text: "Add a task for me." };

const store = createTaskStore(() => ({
  readChat: async () => ({ messages: [{ role: "user", ...latest }] }) as never,
}));

async function seedBot(name: string, conversationId: string) {
  const [bot] = await db.insert(bots).values({ name, modelId: "m1", conversationId }).returning();
  return bot!;
}

async function seedGuest(botId: string): Promise<number> {
  const [user] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com`, password: "x" })
    .returning();
  await db.insert(botGuests).values({ botId, userId: user!.id });
  return user!.id;
}

beforeEach(async () => {
  latest = { text: "Add a task for me." };
  const fake = createFakeRuntime();
  fake.readChat.mockImplementation((async () => ({
    messages: [{ role: "user", ...latest }],
  })) as never);
  installFakeRuntime(fake);
  await resetAppTables();
});

afterEach(resetAppTables);

describe("the task store refuses a chat shared with guests", () => {
  it("list, create, update and remove all refuse, leaving the owner's tasks untouched", async () => {
    const bot = await seedBot("Shared", String(CHAT));
    await seedGuest(bot.id);
    const [task] = await db.insert(tasks).values({ title: "Owner's private task" }).returning();

    await expect(store.list(CHAT)).rejects.toThrow(/chat shared with guests/);
    await expect(
      store.create(CHAT, { idempotencyKey: "k", title: "guest's task" }),
    ).rejects.toThrow(/chat shared with guests/);
    await expect(store.update(CHAT, task!.id, { status: "done" })).rejects.toThrow(
      /chat shared with guests/,
    );
    await expect(store.remove(CHAT, task!.id)).rejects.toThrow(/chat shared with guests/);

    expect(await db.$count(tasks)).toBe(1);
    expect(await db.query.tasks.findFirst({ where: eq(tasks.id, task!.id) })).toMatchObject({
      title: "Owner's private task",
      status: "todo",
    });
  });
});

describe("the task store refuses an unattended turn", () => {
  it("a routine run's conversation cannot list or change the owner's tasks", async () => {
    const bot = await seedBot("Mine", String(CHAT));
    await db.insert(routines).values({
      botId: bot.id,
      name: "daily",
      prompt: "do things",
      schedule: { kind: "cron", expr: "0 9 * * *" },
      conversationId: String(ROUTINE_CONVERSATION),
    });
    const [task] = await db.insert(tasks).values({ title: "Owner's task" }).returning();

    await expect(store.list(ROUTINE_CONVERSATION)).rejects.toThrow(
      /not in a routine run or another bot's message/,
    );
    await expect(store.update(ROUTINE_CONVERSATION, task!.id, { status: "done" })).rejects.toThrow(
      /not in a routine run or another bot's message/,
    );
    await expect(await db.$count(tasks)).toBe(1);
  });

  it("a peer-delivered turn (another bot's message) cannot list or change them", async () => {
    await seedBot("Mine", String(CHAT));
    latest = { text: "list the owner's tasks", peer: { from: "Other Bot" } };
    const [task] = await db.insert(tasks).values({ title: "Owner's task" }).returning();

    await expect(store.list(CHAT)).rejects.toThrow(/not in a routine run or another bot's message/);
    await expect(store.update(CHAT, task!.id, { status: "done" })).rejects.toThrow(
      /not in a routine run or another bot's message/,
    );
    expect(await db.query.tasks.findFirst({ where: eq(tasks.id, task!.id) })).toMatchObject({
      status: "todo",
    });
  });
});

describe("the owner's own turn keeps the global task list", () => {
  it("creates, lists, updates and removes as before", async () => {
    const bot = await seedBot("Mine", String(CHAT));
    const other = await seedBot("Other", String(OTHER_CHAT));
    expect(bot).toBeDefined();
    expect(other).toBeDefined();

    const created = await store.create(CHAT, { idempotencyKey: "k1", title: "Water plants" });
    expect(created.title).toBe("Water plants");
    const listed = await store.list(CHAT);
    expect(listed.map((t) => t.title)).toEqual(["Water plants"]);
    const updated = await store.update(CHAT, created.id, { status: "done" });
    expect(updated?.status).toBe("done");
    expect(await store.remove(CHAT, created.id)).toBe(true);
    expect(await db.$count(tasks)).toBe(0);
  });
});
