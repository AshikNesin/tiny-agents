import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { MEMORY_PAGE_LIMITS } from "../../../../packages/agent/src/index";
import { memoryStore } from "../../../../apps/web/src/core-plugins/memory/server/memories.store";
import {
  exportAllMemoryMarkdown,
  listPageRevisions,
  undoMemoryPage,
  upsertMemoryPage,
} from "../../../../apps/web/src/core-plugins/memory/server/memories.pages";
import { redactMemorySecrets } from "../../../../apps/web/src/core-plugins/memory/server/memories.redact";
import { bots, db } from "../../../../apps/web/src/server/db";
import { resetAppTables, seedBot as insertBot, whileTableIsMissing } from "../../fixtures";

afterEach(async () => {
  await resetAppTables();
});

async function seedBot(name = "Test") {
  const bot = await insertBot({ name, modelId: "m" });
  return { botId: bot.id, conversationId: Number(bot.conversationId) };
}

describe("memoryStore (virtual Markdown pages)", () => {
  it("writes and reads USER.md shared across all bots and MEMORY.md per bot", async () => {
    const a = await seedBot("Alpha");
    const b = await seedBot("Beta");

    const wroteUser = await memoryStore.writePage!(a.conversationId, {
      path: "USER.md",
      content: "- Prefers TypeScript\n- Lives in Chennai",
      reason: "User stated preferences",
    });
    expect(wroteUser).toMatchObject({
      status: "saved",
      redacted: false,
      page: { path: "USER.md", scope: "owner" },
    });

    const wroteBot = await memoryStore.writePage!(a.conversationId, {
      path: "MEMORY.md",
      content: "- Alpha manages deployments",
    });
    expect(wroteBot).toMatchObject({
      status: "saved",
      page: { path: "MEMORY.md", scope: "bot" },
    });

    const snapA = await memoryStore.snapshot!(a.conversationId);
    const snapB = await memoryStore.snapshot!(b.conversationId);
    expect(snapA?.ownerCore?.content).toContain("Prefers TypeScript");
    expect(snapA?.botCore?.content).toContain("Alpha manages deployments");
    expect(snapB?.ownerCore?.content).toContain("Prefers TypeScript");
    expect(snapB?.botCore).toBeNull();
    expect(snapA?.ownerCore?.learnedHere).toBe(true);
    expect(snapB?.ownerCore?.learnedHere).toBe(false);
  });

  it("supports shared/<slug>.md across bots and topics/<slug>.md per bot with FTS5 search", async () => {
    const a = await seedBot("Alpha");
    const b = await seedBot("Beta");

    await memoryStore.writePage!(a.conversationId, {
      path: "shared/projects.md",
      content: "# Projects\n- tiny-agents runs on Fly and Coolify",
    });
    await memoryStore.writePage!(a.conversationId, {
      path: "topics/deploy.md",
      content: "- Staging port is 4100\n- Use pnpm build before release",
    });

    const searchA = await memoryStore.searchPages!(a.conversationId, { query: "staging port" });
    expect(searchA.status).toBe("found");
    if (searchA.status === "found") {
      expect(searchA.hits.map((h) => h.path)).toContain("topics/deploy.md");
    }

    const searchBShared = await memoryStore.searchPages!(b.conversationId, { query: "Coolify" });
    expect(searchBShared.status).toBe("found");
    if (searchBShared.status === "found") {
      expect(searchBShared.hits.map((h) => h.path)).toContain("shared/projects.md");
    }

    const searchBPrivate = await memoryStore.searchPages!(b.conversationId, {
      query: "staging port",
    });
    expect(searchBPrivate).toEqual({ status: "found", hits: [] });
  });

  it("enforces hard budgets and returns exact char counts when over budget", async () => {
    const { conversationId } = await seedBot();
    const oversized = "a".repeat(MEMORY_PAGE_LIMITS.userMd + 10);
    const res = await memoryStore.writePage!(conversationId, {
      path: "USER.md",
      content: oversized,
    });
    expect(res).toEqual({
      status: "over_budget",
      path: "USER.md",
      charCount: MEMORY_PAGE_LIMITS.userMd + 10,
      charLimit: MEMORY_PAGE_LIMITS.userMd,
    });
  });

  it("redacts secrets deterministically before persisting", async () => {
    const { conversationId } = await seedBot();
    const res = await memoryStore.writePage!(conversationId, {
      path: "MEMORY.md",
      content: "- OpenAI key is sk-proj-abcdefghijklmnopqrstuvwxyz123456\n- Prefers pnpm",
    });
    expect(res.status).toBe("saved");
    if (res.status === "saved") {
      expect(res.redacted).toBe(true);
      expect(res.page.content).not.toContain("sk-proj-");
      expect(res.page.content).toContain("Prefers pnpm");
    }
    expect(
      redactMemorySecrets("Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9").redacted,
    ).toBe(true);
  });

  it("records revisions, detects optimistic concurrency conflicts, and supports 1-click undo", async () => {
    const { botId } = await seedBot();
    const first = upsertMemoryPage({
      botId,
      path: "MEMORY.md",
      content: "- Likes tea",
      source: "user",
      reason: "Initial",
    });
    expect(first.status).toBe("saved");
    if (first.status !== "saved") return;

    const second = upsertMemoryPage({
      botId,
      path: "MEMORY.md",
      content: "- Likes coffee",
      source: "capture",
      reason: "Auto-learned",
      expectedRevision: 1,
    });
    expect(second.status).toBe("saved");

    const conflict = upsertMemoryPage({
      botId,
      path: "MEMORY.md",
      content: "- Stale edit",
      source: "user",
      expectedRevision: 1,
    });
    expect(conflict).toEqual({ status: "conflict", currentRevision: 2 });

    const revisions = listPageRevisions(first.page.id);
    expect(revisions.map((r) => [r.revision, r.source])).toEqual([
      [2, "capture"],
      [1, "user"],
    ]);

    const undone = undoMemoryPage(first.page.id);
    expect(undone.content).toBe("- Likes tea");
    expect(undone.lastSource).toBe("undo");
    expect(undone.revision).toBe(3);
  });

  it("exports all non-empty pages as portable Markdown", async () => {
    const { botId } = await seedBot("Writer");
    upsertMemoryPage({ path: "USER.md", content: "- Ashik", source: "user" });
    upsertMemoryPage({ botId, path: "MEMORY.md", content: "- Crisp tone", source: "user" });
    const exported = exportAllMemoryMarkdown();
    expect(exported.pageCount).toBe(2);
    expect(exported.markdown).toContain("# USER.md");
    expect(exported.markdown).toContain("# Bot: Writer");
    expect(exported.markdown).toContain("## MEMORY.md");
  });

  it("refuses operations when memory is disabled or owner lookup fails", async () => {
    const { botId, conversationId } = await seedBot();
    await db.update(bots).set({ memoryEnabled: false }).where(eq(bots.id, botId));
    expect(
      await memoryStore.writePage!(conversationId, { path: "MEMORY.md", content: "- Hi" }),
    ).toEqual({
      status: "disabled",
    });
    expect(await memoryStore.readPage!(conversationId)).toEqual({ status: "disabled" });
    expect(await memoryStore.searchPages!(conversationId, { query: "hi" })).toEqual({
      status: "disabled",
    });
    expect(await memoryStore.deletePage!(conversationId, { path: "MEMORY.md" })).toEqual({
      status: "disabled",
    });
    await expect(
      whileTableIsMissing("routine_runs", () =>
        memoryStore.writePage!(424_242, { path: "MEMORY.md", content: "- Hi" }),
      ),
    ).resolves.toEqual({ status: "disabled" });
  });
});
