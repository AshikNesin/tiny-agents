import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { db, botSkills, bots, skills } from "../../../../apps/web/src/server/db";
import { seedRoutineRun } from "../../fixtures";
import {
  chatOwner,
  conversationOwner,
  isUnattended,
} from "../../../../apps/web/src/server/api/bots/bots.owner";
import { browserTargetForConversation } from "../../../../apps/web/src/server/api/live/browser.targets";
import { skillStore } from "../../../../apps/web/src/core-plugins/skills/server/skills.store";

const botIds: string[] = [];
const skillIds: string[] = [];
afterEach(async () => {
  await db.delete(bots).where(inArray(bots.id, botIds.splice(0)));
  await db.delete(skills).where(inArray(skills.id, skillIds.splice(0)));
});

async function seed() {
  const chat = Math.floor(Math.random() * 1_000_000_000);
  const [bot] = await db
    .insert(bots)
    .values({
      name: randomUUID(),
      modelId: "m",
      conversationId: String(chat),
      browserProfile: "own",
      browserPlace: null,
    })
    .returning();
  botIds.push(bot!.id);
  const routine = await seedRoutineRun(
    {
      botId: bot!.id,
      name: "digest",
      prompt: "Do it.",
      schedule: { kind: "interval", minutes: 60 },
    },
    chat + 1,
  );
  return { bot: bot!, routine: routine!, chat, routineConversation: chat + 1 };
}

const reader = (last: { text: string; peer?: unknown }) => ({
  readChat: vi.fn(async () => ({ messages: [{ role: "user", ...last }] }) as never),
});

describe("conversationOwner", () => {
  it("resolves a bot's chat and its routines' conversations to the bot", async () => {
    const { bot, routine, chat, routineConversation } = await seed();
    const fields = {
      id: bot.id,
      name: bot.name,
      modelId: "m",
      browserProfile: "own",
      browserPlace: null,
      memoryEnabled: true,
      shared: false,
    };
    expect(await conversationOwner(chat)).toEqual({ kind: "chat", bot: fields });
    expect(await conversationOwner(routineConversation)).toEqual({
      kind: "routine",
      bot: fields,
      routineId: routine.id,
    });
    expect(await conversationOwner(chat + 2)).toBeUndefined();
    expect(await chatOwner(chat)).toEqual(fields);
    expect(await chatOwner(routineConversation)).toBeUndefined();
  });
});

describe("isUnattended", () => {
  it("a routine's conversation is never the owner's, whatever its messages say", async () => {
    const { chat, routineConversation } = await seed();
    const owner = reader({ text: "Do it." });
    expect(await isUnattended(routineConversation, owner)).toBe(true);
    expect(owner.readChat).not.toHaveBeenCalled();
    expect(await isUnattended(chat, owner)).toBe(false);
    expect(await isUnattended(chat, reader({ text: '**Routine "digest":** hi' }))).toBe(false);
    expect(await isUnattended(chat, reader({ text: "hi", peer: { kind: "message" } }))).toBe(true);
    const known = await conversationOwner(routineConversation);
    expect(await isUnattended(routineConversation, owner, known)).toBe(true);
  });
});

describe("a conversation driven by an outside caller", () => {
  it("is attended, though nobody has written a message in it", async () => {
    const { chat } = await seed();
    const bot = (await conversationOwner(chat))!.bot;
    const nobodyWrote = { readChat: vi.fn(async () => ({ messages: [] }) as never) };
    expect(await isUnattended(chat + 2, nobodyWrote, { kind: "chat", bot })).toBe(true);
    expect(
      await isUnattended(chat + 2, nobodyWrote, { kind: "outside", bot, caller: "api_key:1" }),
    ).toBe(false);
  });
});

describe("tool-side lookups from a routine run", () => {
  it("get the bot's browser and skills", async () => {
    const { bot, routineConversation } = await seed();
    expect(await browserTargetForConversation(routineConversation)).toEqual({
      profile: `bot-${bot.id}`,
      tab: bot.id,
    });
    const [skill] = await db
      .insert(skills)
      .values({ name: `skill-${randomUUID()}`, description: "d", body: "b" })
      .returning();
    skillIds.push(skill!.id);
    await db.insert(botSkills).values({ botId: bot.id, skillId: skill!.id });
    expect(await skillStore.list(routineConversation)).toEqual([
      { name: skill!.name, description: "d" },
    ]);
  });
});
