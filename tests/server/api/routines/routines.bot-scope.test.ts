import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { db, routineRuns, routines } from "../../../../apps/web/src/server/db";
import { createRoutineStore } from "../../../../apps/web/src/core-plugins/routines/server/routines.toolkit-store";
import { setRoutinesHost } from "../../../../apps/web/src/core-plugins/routines/server/routines.tick";
import {
  createFakeRuntime,
  installFakeRuntime,
  resetAppTables,
  seedBot as seedBotRow,
  type FakeRuntime,
} from "../../fixtures";

const store = createRoutineStore();

const CHAT = 11;
const OTHER_CHAT = 12;

let fake: FakeRuntime;

beforeEach(async () => {
  vi.clearAllMocks();
  fake = createFakeRuntime();
  fake.createConversation.mockResolvedValue(99);
  installFakeRuntime(fake);
  setRoutinesHost({
    runtime: fake,
    channel: {
      send: async () => ({ conversationId: CHAT }),
      post: async () => ({ conversationId: CHAT }),
      startUnattended: async () => ({ conversationId: 99 }),
    },
  });
  await resetAppTables();
});

afterEach(async () => {
  setRoutinesHost(undefined);
  await resetAppTables();
});

async function seedBot(name: string, conversationId: string) {
  return seedBotRow({ name, conversationId });
}

async function seedRoutine(botId: string, name = "digest") {
  const [routine] = await db
    .insert(routines)
    .values({
      botId,
      name,
      prompt: `Prompt of ${name}`,
      schedule: { kind: "cron", expr: "0 9 * * 1-5" },
      enabled: true,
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
    expect(listed[0]).toMatchObject({
      id: own.id,
      sentence: "At 09:00, Monday through Friday (Asia/Kolkata)",
    });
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
