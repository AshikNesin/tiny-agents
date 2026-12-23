import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { db, routines } from "../../../apps/web/src/server/db";
import { createRoutineStore } from "../../../apps/web/src/core-plugins/routines/server/routines.toolkit-store";
import { createFakeRuntime, installFakeRuntime, resetAppTables, seedBot } from "../fixtures";

const CALLER_CHAT = 9201;

async function seedRoutine(botId: string, name: string) {
  const [routine] = await db
    .insert(routines)
    .values({
      botId,
      name,
      prompt: `Prompt of ${name}`,
      schedule: { kind: "cron", expr: "0 9 * * 1-5" },
      enabled: false,
    })
    .returning();
  return routine!;
}

describe("S10: the routines toolkit stays inside the calling bot", () => {
  beforeEach(async () => {
    const fake = createFakeRuntime();
    fake.readChat.mockImplementation((async () => ({
      messages: [{ role: "user", text: "please" }],
    })) as never);
    installFakeRuntime(fake);
    await resetAppTables();
  });
  afterEach(resetAppTables);

  it("lists only the caller's routines and refuses another bot's by id", async () => {
    const caller = await seedBot({ name: "Caller", conversationId: String(CALLER_CHAT) });
    const victim = await seedBot({ name: "Victim", conversationId: "9202" });
    const own = await seedRoutine(caller.id, "mine");
    const foreign = await seedRoutine(victim.id, "theirs");
    const store = createRoutineStore();

    const listed = await store.list(CALLER_CHAT);
    expect(listed.map((r) => r.id)).toEqual([own.id]);

    const updated = await store.update(CALLER_CHAT, foreign.id, {
      name: "renamed by caller",
      prompt: "Caller's prompt",
    });
    expect(updated).toBeUndefined();
    const row = await db.query.routines.findFirst({ where: eq(routines.id, foreign.id) });
    expect(row).toMatchObject({
      botId: victim.id,
      name: "theirs",
      prompt: "Prompt of theirs",
    });

    expect(await store.remove(CALLER_CHAT, foreign.id)).toBe(false);
    expect(await db.query.routines.findFirst({ where: eq(routines.id, foreign.id) })).toBeDefined();
    expect((await store.list(CALLER_CHAT)).map((r) => r.id)).toEqual([own.id]);
  });
});
