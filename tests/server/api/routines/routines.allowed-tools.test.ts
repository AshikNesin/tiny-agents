import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Capability } from "../../../../packages/agent/src/capabilities";
import { db, routines } from "../../../../apps/web/src/server/db";
import { botChannel } from "../../../../apps/web/src/server/api/bots/bots.channel";
import { createRoutineStore } from "../../../../apps/web/src/core-plugins/routines/server/routines.toolkit-store";
import * as service from "../../../../apps/web/src/core-plugins/routines/server/routines.service";
import { setRoutinesHost } from "../../../../apps/web/src/core-plugins/routines/server/routines.tick";
import {
  createFakeRuntime,
  installFakeRuntime,
  resetAppTables,
  seedBot,
  type FakeRuntime,
} from "../../fixtures";

const store = createRoutineStore();
const CHAT = 21;
const RUN_CONVERSATION = 99;

const browser = {
  id: "browser",
  kind: "toolkit",
  name: "Browser",
  description: "A browser",
  tools: [
    { name: "browser_run", label: "Ran browser", description: "Drive the browser" },
    { name: "browser_fill_secret", label: "Filled", description: "Fill", vault: true },
    { name: "delete_routine", label: "Deleted", description: "Delete", askOnly: true },
  ],
} as unknown as Capability;

let fake: FakeRuntime;

beforeEach(async () => {
  vi.clearAllMocks();
  fake = createFakeRuntime();
  fake.createConversation.mockResolvedValue(RUN_CONVERSATION);
  fake.listCapabilities.mockReturnValue([browser]);
  installFakeRuntime(fake);
  setRoutinesHost({
    runtime: fake,
    channel: botChannel(fake as unknown as Parameters<typeof botChannel>[0]),
  });
  await resetAppTables();
});

afterEach(async () => {
  setRoutinesHost(undefined);
  await resetAppTables();
});

async function seedRoutine(botId: string, tools: string[] | null = null) {
  const [routine] = await db
    .insert(routines)
    .values({
      botId,
      name: "Daily E2E check",
      prompt: "Sign in and check the app.",
      schedule: { kind: "cron", expr: "0 9 * * *" },
      enabled: true,
      tools,
    })
    .returning();
  return routine!;
}

function runPermissions(): Record<string, string> {
  const config = fake.createConversation.mock.calls.at(-1)?.[0];
  return (config?.capabilities?.permissions ?? {}) as Record<string, string>;
}

describe("a routine's own allowed tools", () => {
  it("lets its run use a tool on Ask, which a run without the list is refused", async () => {
    const bot = await seedBot({ conversationId: String(CHAT) });
    const plain = await seedRoutine(bot.id);
    const granted = await seedRoutine(bot.id);

    await service.runNow(plain.id);
    expect(runPermissions().browser_run).toBeUndefined();

    const updated = await store.update(CHAT, granted.id, { allow: ["browser_run"] });
    expect(updated?.allow).toEqual(["browser_run"]);
    await service.runNow(granted.id);
    expect(runPermissions().browser_run).toBe("allow");
  });

  it("keeps an allowed tool inside a run limited to the tools its test used", async () => {
    const bot = await seedBot({ conversationId: String(CHAT) });
    const routine = await seedRoutine(bot.id, ["web_fetch"]);
    await store.update(CHAT, routine.id, { allow: ["browser_run"] });

    await service.runNow(routine.id);
    expect(runPermissions().browser_run).toBe("allow");
  });

  it("never turns on a tool the owner set Off for the bot", async () => {
    const bot = await seedBot({
      conversationId: String(CHAT),
      toolPermissions: JSON.stringify({ browser_run: "off" }),
    });
    const routine = await seedRoutine(bot.id);
    await store.update(CHAT, routine.id, { allow: ["browser_run"] });

    await service.runNow(routine.id);
    expect(runPermissions().browser_run).toBe("off");
  });

  it("refuses tools a routine can't be allowed, and stores nothing", async () => {
    const bot = await seedBot({ conversationId: String(CHAT) });
    const routine = await seedRoutine(bot.id);

    await expect(
      store.update(CHAT, routine.id, {
        allow: ["browser_runn", "delete_routine", "browser_fill_secret"],
      }),
    ).rejects.toThrow(
      'There is no tool named "browser_runn". delete_routine always asks, so a routine can\'t ' +
        "use it. browser_fill_secret fills a vault item, so leave it out of allow: a routine can " +
        "already fill any vault item with Use in schedules turned on in the Vault.",
    );
    const row = await db.query.routines.findFirst({ where: eq(routines.id, routine.id) });
    expect(row?.allowedTools).toBeNull();
  });

  it("clears the list with [] and when the routine moves to another bot", async () => {
    const bot = await seedBot({ conversationId: String(CHAT) });
    const other = await seedBot({ conversationId: "22" });
    const routine = await seedRoutine(bot.id);

    await store.update(CHAT, routine.id, { allow: ["browser_run"] });
    expect((await store.update(CHAT, routine.id, { allow: [] }))?.allow).toEqual([]);

    await store.update(CHAT, routine.id, { allow: ["browser_run"] });
    expect((await service.update(routine.id, { botId: other.id })).allowedTools).toEqual([]);
  });
});
