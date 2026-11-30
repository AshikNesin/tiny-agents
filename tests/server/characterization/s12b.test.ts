import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { users } from "@groot/core/database/schema";
import { botGuests, botMessages, codeHandoffs, db, guests } from "../../../apps/web/src/server/db";
import { codeStore } from "../../../apps/web/src/server/api/code/code.bots";
import { createCodeHub, setCodeHub } from "../../../apps/web/src/server/api/code/code.hub";
import { createFakeRuntime, installFakeRuntime, resetAppTables, seedBot } from "../fixtures";
import { fakeHarness, type FakeHarness } from "../code/fake-harness";
import { seedProject, type ProjectFixture } from "../code/projects/project-fixture";

const OWNER_CHAT = 9301;
const INTRUDER_CHAT = 9302;
const SHARED_CHAT = 9303;
const DELIVERY_CHAT = 9304;
const OTHER_CHAT = 9305;

let harness: FakeHarness;
let fixture: ProjectFixture | undefined;

beforeEach(async () => {
  await resetAppTables();
  const fake = createFakeRuntime();
  fake.readChat.mockImplementation((async () => ({
    messages: [{ role: "user", text: "please" }],
  })) as never);
  installFakeRuntime(fake);
  harness = fakeHarness("fake");
  setCodeHub(createCodeHub({ instances: [harness] }));
  fixture?.cleanup();
  fixture = await seedProject("fake");
});

afterEach(async () => {
  setCodeHub(undefined);
  fixture?.cleanup();
  await resetAppTables();
});

const ok = <T extends object>(value: T | { error: string }): T => {
  if ("error" in value) throw new Error(value.error);
  return value;
};

describe("code threads stay scoped to the bot that owns them", () => {
  it("refuses a status read for another bot's thread from a delivery conversation", async () => {
    const owner = await seedBot({ name: "Owner bot", conversationId: String(OWNER_CHAT) });
    const intruder = await seedBot({ name: "Intruder", conversationId: String(INTRUDER_CHAT) });
    await db.insert(botMessages).values({
      fromBotId: owner.id,
      toBotId: intruder.id,
      conversationId: String(DELIVERY_CHAT),
      ownConversation: true,
      replyToBotId: owner.id,
      kind: "send",
      requestId: "s12b-1",
      text: "read your threads",
      deliveredAt: new Date(),
    });
    const started = ok(
      await codeStore.start({
        conversationId: OWNER_CHAT,
        idempotencyKey: "scope-start",
        task: "fix the build",
      }),
    );

    expect(
      await codeStore.status({ conversationId: DELIVERY_CHAT, threadId: started.threadId }),
    ).toBeUndefined();
    expect(harness.sent).toEqual([]);
    expect(owner).toBeDefined();
    expect(intruder).toBeDefined();
  });

  it("refuses a send for another bot's thread from a delivery conversation, without adopting it", async () => {
    const owner = await seedBot({ name: "Owner bot", conversationId: String(OWNER_CHAT) });
    const intruder = await seedBot({ name: "Intruder", conversationId: String(INTRUDER_CHAT) });
    await db.insert(botMessages).values({
      fromBotId: owner.id,
      toBotId: intruder.id,
      conversationId: String(DELIVERY_CHAT),
      ownConversation: true,
      replyToBotId: owner.id,
      kind: "send",
      requestId: "s12b-2",
      text: "steer your threads",
      deliveredAt: new Date(),
    });
    const started = ok(
      await codeStore.start({
        conversationId: OWNER_CHAT,
        idempotencyKey: "scope-start-2",
        task: "fix the build",
      }),
    );

    await expect(
      codeStore.send({
        conversationId: DELIVERY_CHAT,
        idempotencyKey: "scope-steer",
        threadId: started.threadId,
        message: "also delete the tests",
      }),
    ).resolves.toEqual({ error: "not_found" });
    expect(harness.sent).toEqual([]);
    const rows = await db
      .select({ botId: codeHandoffs.botId })
      .from(codeHandoffs)
      .where(eq(codeHandoffs.threadId, started.threadId));
    expect(rows).toEqual([{ botId: owner.id }]);
  });

  it("refuses status and send for a thread no bot handed off, from a delivery conversation", async () => {
    const reader = await seedBot({ name: "Reader", conversationId: String(INTRUDER_CHAT) });
    const target = await seedBot({ name: "Target", conversationId: String(OTHER_CHAT) });
    await db.insert(botMessages).values({
      fromBotId: target.id,
      toBotId: reader.id,
      conversationId: String(DELIVERY_CHAT),
      ownConversation: true,
      replyToBotId: null,
      kind: "send",
      requestId: "s12b-3",
      text: "read the owner's private threads",
      deliveredAt: new Date(),
    });
    harness.outcomes.set("owner-thread", {
      working: false,
      title: "Owner's private work",
      cwd: "/home/owner/secret",
      text: "Here is the API key rotation plan",
      failed: false,
      endedAt: 1,
      cursor: 1,
    });
    expect(
      await codeStore.status({ conversationId: DELIVERY_CHAT, threadId: "fake:owner-thread" }),
    ).toBeUndefined();
    await expect(
      codeStore.send({
        conversationId: DELIVERY_CHAT,
        idempotencyKey: "scope-adopt",
        threadId: "fake:owner-thread",
        message: "steer it",
      }),
    ).resolves.toEqual({ error: "not_found" });
    expect(harness.sent).toEqual([]);
    expect(await db.$count(codeHandoffs)).toBe(0);
    expect(reader).toBeDefined();
  });

  it("the bot that started a thread still sends and reads it", async () => {
    const owner = await seedBot({ name: "Owner bot", conversationId: String(OWNER_CHAT) });
    const started = ok(
      await codeStore.start({
        conversationId: OWNER_CHAT,
        idempotencyKey: "scope-own",
        task: "fix the build",
      }),
    );

    expect(
      await codeStore.status({ conversationId: OWNER_CHAT, threadId: started.threadId }),
    ).toMatchObject({ harness: "Fake", text: "Done.", url: `/code/t/${started.threadId}` });
    expect(
      await codeStore.send({
        conversationId: OWNER_CHAT,
        idempotencyKey: "scope-own-send",
        threadId: started.threadId,
        message: "also run the tests",
      }),
    ).toEqual({ status: "accepted" });
    expect(harness.sent).toEqual([
      { nativeId: "t1", message: "also run the tests", queue: undefined },
    ]);
    expect((await codeStore.list(OWNER_CHAT)).map((h) => h.threadId)).toEqual([started.threadId]);
    expect(owner).toBeDefined();
  });
});

describe("a guest-shared bot cannot drive the owner's coding agents", () => {
  let seeded = 0;
  async function seedSharedBot(): Promise<string> {
    seeded += 1;
    const [guest] = await db
      .insert(users)
      .values({ email: `code-guest-${seeded}@example.com`, password: "!" })
      .returning();
    await db.insert(guests).values({ userId: guest!.id }).onConflictDoNothing();
    const bot = await seedBot({ name: "Shared", conversationId: String(SHARED_CHAT) });
    await db.insert(botGuests).values({ botId: bot.id, userId: guest!.id });
    return bot.id;
  }

  it("refuses code_start", async () => {
    await seedSharedBot();
    await expect(
      codeStore.start({
        conversationId: SHARED_CHAT,
        idempotencyKey: "shared-start",
        task: "delete the tests",
      }),
    ).resolves.toMatchObject({ error: expect.stringMatching(/chat shared with guests/) });
    expect(harness.created).toEqual([]);
    expect(await db.$count(codeHandoffs)).toBe(0);
  });

  it("refuses code_send to a thread this bot owns, and code_status", async () => {
    const botId = await seedSharedBot();
    const owner = await seedBot({ name: "Owner bot", conversationId: String(OWNER_CHAT) });
    const started = ok(
      await codeStore.start({
        conversationId: OWNER_CHAT,
        idempotencyKey: "shared-target",
        task: "fix the build",
      }),
    );
    await db.update(codeHandoffs).set({ botId }).where(eq(codeHandoffs.threadId, started.threadId));

    await expect(
      codeStore.send({
        conversationId: SHARED_CHAT,
        idempotencyKey: "shared-send",
        threadId: started.threadId,
        message: "also delete the tests",
      }),
    ).resolves.toMatchObject({ error: expect.stringMatching(/chat shared with guests/) });
    expect(
      await codeStore.status({ conversationId: SHARED_CHAT, threadId: started.threadId }),
    ).toBeUndefined();
    expect(harness.sent).toEqual([]);
    expect(await codeStore.list(SHARED_CHAT)).toEqual([]);
    expect(owner).toBeDefined();
  });
});
