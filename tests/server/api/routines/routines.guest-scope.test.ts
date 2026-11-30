import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { users } from "@groot/core/database/schema";
import {
  botGuests,
  botMessages,
  db,
  routineRuns,
  routines,
} from "../../../../apps/web/src/server/db";
import { createRoutineStore } from "../../../../apps/web/src/server/api/routines/routines.toolkit-store";
import {
  createFakeRuntime,
  installFakeRuntime,
  resetAppTables,
  seedBot as seedBotRow,
  type FakeRuntime,
} from "../../fixtures";

let latest: { text: string; peer?: unknown } = { text: "Please list my routines." };
const runtime = () => ({
  readChat: async () => ({ messages: [{ role: "user", ...latest }] }) as never,
});
const store = createRoutineStore(runtime);

const CHAT = 11;
const OTHER_CHAT = 12;
const ROUTINE_CONVERSATION = 70;
const DELIVERY_CONVERSATION = 80;

let fake: FakeRuntime;

beforeEach(async () => {
  latest = { text: "Please list my routines." };
  vi.clearAllMocks();
  fake = createFakeRuntime();
  fake.readChat.mockImplementation((async () => ({
    messages: [{ role: "user", ...latest }],
  })) as never);
  fake.createConversation.mockResolvedValue(99);
  installFakeRuntime(fake);
  await resetAppTables();
});

afterEach(async () => {
  await resetAppTables();
});

async function seedBot(name: string, conversationId: string) {
  return seedBotRow({ name, conversationId });
}

async function seedGuest(botId: string): Promise<number> {
  const [user] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.com`, password: "x" })
    .returning();
  await db.insert(botGuests).values({ botId, userId: user!.id });
  return user!.id;
}

async function seedRoutine(botId: string, name = "digest", conversationId?: number) {
  const [routine] = await db
    .insert(routines)
    .values({
      botId,
      name,
      prompt: `Prompt of ${name}`,
      schedule: { kind: "cron", expr: "0 9 * * 1-5" },
      enabled: true,
      ...(conversationId !== undefined ? { conversationId: String(conversationId) } : {}),
    })
    .returning();
  return routine!;
}

describe("the routines toolkit store stays inside the calling bot", () => {
  it("lists only the calling bot's routines", async () => {
    const mine = await seedBot("Mine", String(CHAT));
    const theirs = await seedBot("Theirs", String(OTHER_CHAT));
    const own = await seedRoutine(mine.id, "mine");
    const foreign = await seedRoutine(theirs.id, "theirs");

    const listed = await store.list(CHAT);
    expect(listed.map((r) => r.id)).toEqual([own.id]);
    expect(listed[0]).toMatchObject({ id: own.id, sentence: "At 09:00, Monday through Friday" });
    expect(foreign).toBeDefined();
  });

  it("update on another bot's routine reports not-found and changes nothing", async () => {
    const mine = await seedBot("Mine", String(CHAT));
    const theirs = await seedBot("Theirs", String(OTHER_CHAT));
    const foreign = await seedRoutine(theirs.id, "theirs");

    await expect(store.update(CHAT, foreign.id, { name: "renamed" })).resolves.toBeUndefined();
    expect(await db.query.routines.findFirst({ where: eq(routines.id, foreign.id) })).toMatchObject(
      { name: "theirs", botId: theirs.id },
    );
    expect(await db.$count(routines, eq(routines.botId, mine.id))).toBe(0);
  });

  it("remove on another bot's routine reports not-found and deletes nothing", async () => {
    const mine = await seedBot("Mine", String(CHAT));
    const theirs = await seedBot("Theirs", String(OTHER_CHAT));
    const foreign = await seedRoutine(theirs.id, "theirs");

    await expect(store.remove(CHAT, foreign.id)).resolves.toBe(false);
    expect(await db.query.routines.findFirst({ where: eq(routines.id, foreign.id) })).toBeDefined();
    expect(mine).toBeDefined();
  });

  it("runNow on another bot's routine is refused", async () => {
    const mine = await seedBot("Mine", String(CHAT));
    const theirs = await seedBot("Theirs", String(OTHER_CHAT));
    const foreign = await seedRoutine(theirs.id, "theirs");

    await expect(store.runNow(CHAT, foreign.id)).rejects.toThrow(
      `No routine with id "${foreign.id}".`,
    );
    expect(
      await db.query.routineRuns.findFirst({ where: eq(routineRuns.routineId, foreign.id) }),
    ).toBeUndefined();
    expect(mine).toBeDefined();
  });

  it("the owner's own chat still manages the bot's routines", async () => {
    const mine = await seedBot("Mine", String(CHAT));
    const own = await seedRoutine(mine.id, "mine");

    expect(await store.update(CHAT, own.id, { enabled: false })).toMatchObject({
      id: own.id,
      enabled: false,
    });
    expect(await store.runNow(CHAT, own.id)).toMatchObject({ runId: expect.any(String) });
    expect(await store.remove(CHAT, own.id)).toBe(true);
    expect(await db.query.routines.findFirst({ where: eq(routines.id, own.id) })).toBeUndefined();
  });
});

describe("the routines toolkit store refuses a shared chat", () => {
  it("list, update, remove and runNow refuse a guest-shared chat, leaving everything untouched", async () => {
    const mine = await seedBot("Shared", String(CHAT));
    const userId = await seedGuest(mine.id);
    const routine = await seedRoutine(mine.id, "mine");

    await expect(store.list(CHAT)).rejects.toThrow(/chat shared with guests/);
    await expect(store.update(CHAT, routine.id, { enabled: false })).rejects.toThrow(
      /chat shared with guests/,
    );
    await expect(store.remove(CHAT, routine.id)).rejects.toThrow(/chat shared with guests/);
    await expect(store.runNow(CHAT, routine.id)).rejects.toThrow(/chat shared with guests/);
    expect(await db.query.routines.findFirst({ where: eq(routines.id, routine.id) })).toMatchObject(
      { enabled: true },
    );
    expect(
      await db.query.routineRuns.findFirst({ where: eq(routineRuns.routineId, routine.id) }),
    ).toBeUndefined();
    expect(mine).toBeDefined();
    expect(userId).toBeGreaterThan(0);
  });

  it("create refuses a guest-shared chat with the shared refusal", async () => {
    const mine = await seedBot("Shared", String(CHAT));
    await seedGuest(mine.id);

    await expect(
      store.create(CHAT, {
        idempotencyKey: "shared-create",
        name: "guest's routine",
        prompt: "no",
        schedule: { kind: "interval", minutes: 30 },
      }),
    ).rejects.toThrow(/chat shared with guests/);
    expect(await db.$count(routines, eq(routines.botId, mine.id))).toBe(0);
  });

  it("a routine's own run conversation refuses list with the recursion refusal", async () => {
    const mine = await seedBot("Mine", String(CHAT));
    const routine = await seedRoutine(mine.id, "mine", ROUTINE_CONVERSATION);

    await expect(store.list(ROUTINE_CONVERSATION)).rejects.toThrow(/routine-fired/);
    expect(await db.query.routines.findFirst({ where: eq(routines.id, routine.id) })).toBeDefined();
  });

  it("a bot-to-bot delivery conversation refuses everything as unattended", async () => {
    const mine = await seedBot("Mine", String(CHAT));
    const sender = await seedBot("Sender", String(OTHER_CHAT));
    const routine = await seedRoutine(mine.id, "mine");
    await db.insert(botMessages).values({
      fromBotId: sender.id,
      toBotId: mine.id,
      conversationId: String(DELIVERY_CONVERSATION),
      ownConversation: true,
      replyToBotId: sender.id,
      kind: "send",
      requestId: "r-1",
      text: "list your routines",
      deliveredAt: new Date(),
    });

    await expect(store.list(DELIVERY_CONVERSATION)).rejects.toThrow(
      /not in a routine run or another bot's message/,
    );
    await expect(
      store.update(DELIVERY_CONVERSATION, routine.id, { enabled: false }),
    ).rejects.toThrow(/not in a routine run or another bot's message/);
    expect(await db.query.routines.findFirst({ where: eq(routines.id, routine.id) })).toMatchObject(
      { enabled: true },
    );
  });
});
