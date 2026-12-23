import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { db, memories } from "../../../apps/web/src/server/db";
import type {
  MemoryPageSaveResult,
  MemoryPagesResponse,
} from "../../../apps/web/src/core-plugins/memory/contract";
import { api, createTestApp, type TestApp } from "../helpers";
import { authToken, resetAppTables, seedBot } from "../fixtures";

const token = await authToken("c21@example.com");

let app: TestApp;

beforeEach(async () => {
  await resetAppTables();
  app = createTestApp();
});

afterEach(resetAppTables);

describe("C21: Memory page concurrency and legacy migration invariants", () => {
  it("rejects stale expectedRevision writes instead of silently clobbering newer edits", async () => {
    const bot = await seedBot({ name: "Memory bot", conversationId: "9901" });
    const first = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: { scope: "bot", botId: bot.id, path: "MEMORY.md", content: "- Likes tea" },
      token,
    });
    expect(first.status).toBe(200);
    expect(first.body.data!.page.revision).toBe(1);

    const second = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: {
        scope: "bot",
        botId: bot.id,
        path: "MEMORY.md",
        content: "- Likes coffee",
        expectedRevision: 1,
      },
      token,
    });
    expect(second.status).toBe(200);
    expect(second.body.data!.page.revision).toBe(2);

    const stale = await api(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: {
        scope: "bot",
        botId: bot.id,
        path: "MEMORY.md",
        content: "- Stale write",
        expectedRevision: 1,
      },
      token,
    });
    expect(stale.status).toBe(409);
  });

  it("skips expired legacy rows when lazily seeding MEMORY.md", async () => {
    const bot = await seedBot({ name: "Memory bot", conversationId: "9902" });
    await db.insert(memories).values([
      {
        botId: bot.id,
        text: "On holiday this week",
        category: "fact",
        source: "manual",
        status: "active",
        until: new Date(Date.now() - 60_000),
      },
      {
        botId: bot.id,
        text: "Prefers pnpm",
        category: "preference",
        source: "manual",
        status: "active",
      },
    ]);

    const listed = await api<MemoryPagesResponse>(app, "/api/v1/memory/pages", { token });
    expect(listed.status).toBe(200);
    expect(listed.body.data!.botPages[bot.id]?.[0]?.content).toBe("- Prefers pnpm");
  });
});
