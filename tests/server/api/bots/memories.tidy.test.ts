import { installAppForTests } from "../../../../apps/web/src/server/app-root";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import {
  dreamBotMemories,
  tidyAllMemories,
} from "../../../../apps/web/src/core-plugins/memory/server/memories.tidy";
import {
  listPageRevisions,
  readBotMemoryPage,
  upsertMemoryPage,
} from "../../../../apps/web/src/core-plugins/memory/server/memories.pages";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import { bots, db } from "../../../../apps/web/src/server/db";
import { resetAppTables, seedBot } from "../../fixtures";
import { FIXED_NOW } from "../../../test-clock";

afterEach(async () => {
  vi.setSystemTime(FIXED_NOW);
  await resetAppTables();
});

const caller = (reply: string) => {
  const complete = vi.fn<SideCaller["complete"]>().mockResolvedValue(reply);
  return { complete };
};

describe("dream memory consolidation", () => {
  it("consolidates pages and records dream revisions for undo", async () => {
    const bot = await seedBot({ name: "Dreamer", modelId: "m" });
    const initial = upsertMemoryPage({
      botId: bot.id,
      path: "MEMORY.md",
      content: "- Likes TypeScript\n- Prefers TypeScript over JS\n- Lives in Chennai",
      source: "capture",
    });
    expect(initial.status).toBe("saved");
    if (initial.status !== "saved") return;

    const side = caller(
      JSON.stringify({
        updates: [
          {
            path: "MEMORY.md",
            action: "upsert",
            content: "- Prefers TypeScript over JS\n- Lives in Chennai",
            reason: "Merged duplicate TypeScript bullets",
          },
        ],
      }),
    );
    const result = await dreamBotMemories(bot.id, side);
    expect(result).toEqual({ changed: 1, paths: ["MEMORY.md"] });
    expect(readBotMemoryPage(bot.id, "MEMORY.md")?.content).toBe(
      "- Prefers TypeScript over JS\n- Lives in Chennai",
    );
    const revs = listPageRevisions(initial.page.id);
    expect(revs[0]).toMatchObject({
      source: "dream",
      reason: "Merged duplicate TypeScript bullets",
    });
  });

  it("skips a rewrite that drops more than 60% of a substantial page", async () => {
    const bot = await seedBot({ name: "Safe", modelId: "m" });
    const longContent = Array.from(
      { length: 10 },
      (_, i) => `- Important fact number ${i + 1} with detail.`,
    ).join("\n");
    upsertMemoryPage({ botId: bot.id, path: "MEMORY.md", content: longContent, source: "user" });

    const side = caller(
      JSON.stringify({
        updates: [{ path: "MEMORY.md", action: "upsert", content: "- Only one line" }],
      }),
    );
    const result = await dreamBotMemories(bot.id, side);
    expect(result.changed).toBe(0);
    expect(readBotMemoryPage(bot.id, "MEMORY.md")?.content).toBe(longContent);
  });

  it("skips when the user edited the page during the model call", async () => {
    const bot = await seedBot({ name: "Race", modelId: "m" });
    upsertMemoryPage({
      botId: bot.id,
      path: "MEMORY.md",
      content: "- Original note",
      source: "user",
    });

    const side: SideCaller = {
      complete: vi.fn(async () => {
        upsertMemoryPage({
          botId: bot.id,
          path: "MEMORY.md",
          content: "- User edited mid-call",
          source: "user",
        });
        return JSON.stringify({
          updates: [{ path: "MEMORY.md", action: "upsert", content: "- Stale dream rewrite" }],
        });
      }),
    };
    const result = await dreamBotMemories(bot.id, side);
    expect(result.changed).toBe(0);
    expect(readBotMemoryPage(bot.id, "MEMORY.md")?.content).toBe("- User edited mid-call");
  });

  it("does not call the model again until a page changes unless forced", async () => {
    const bot = await seedBot({ name: "Idle", modelId: "m" });
    upsertMemoryPage({ botId: bot.id, path: "MEMORY.md", content: "- Fact", source: "user" });
    const side = caller(JSON.stringify({ updates: [] }));
    await dreamBotMemories(bot.id, side);
    expect(side.complete).toHaveBeenCalledTimes(1);

    const second = await dreamBotMemories(bot.id, side);
    expect(second.skippedReason).toBe("No changes since last dream");
    expect(side.complete).toHaveBeenCalledTimes(1);

    await dreamBotMemories(bot.id, side, { force: true });
    expect(side.complete).toHaveBeenCalledTimes(2);
  });

  it("runs across all memory-enabled bots via tidyAllMemories", async () => {
    const on = await seedBot({ name: "On", modelId: "m", memoryEnabled: true });
    const off = await seedBot({ name: "Off", modelId: "m", memoryEnabled: false });
    upsertMemoryPage({ botId: on.id, path: "MEMORY.md", content: "- On fact", source: "user" });
    upsertMemoryPage({ botId: off.id, path: "MEMORY.md", content: "- Off fact", source: "user" });
    const side = caller(JSON.stringify({ updates: [] }));
    installAppForTests({ sideCaller: side });
    try {
      await tidyAllMemories();
      expect(side.complete).toHaveBeenCalledTimes(1);
      const row = await db.query.bots.findFirst({ where: eq(bots.id, on.id) });
      expect(row?.memoryTidiedAt).not.toBeNull();
    } finally {
      installAppForTests({ sideCaller: undefined });
    }
  });
});
