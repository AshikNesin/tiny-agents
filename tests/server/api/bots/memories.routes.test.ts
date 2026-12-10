import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MEMORY_PAGE_LIMITS } from "../../../../packages/agent/src/index";
import { db, guests, memories } from "../../../../apps/web/src/server/db";
import type {
  MemoryExportResponse,
  MemoryPageRevisionsResponse,
  MemoryPageSaveResult,
  MemoryPagesResponse,
} from "../../../../apps/web/src/shared/api/memories";
import { api, createTestApp, type TestApp } from "../../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  TEST_MODEL,
} from "../../fixtures";

const OWNER_ID = 991_101;
const GUEST_ID = 991_102;
const ownerToken = await authToken("memories-owner@example.com", OWNER_ID);
const guestToken = await authToken("memories-guest@example.com", GUEST_ID);

async function seedBot(app: TestApp, name = "Memory bot"): Promise<string> {
  const response = await api<{ id: string }>(app, "/api/v1/bots", {
    method: "POST",
    json: { name, modelId: TEST_MODEL },
    token: ownerToken,
  });
  expect(response.status).toBe(201);
  return response.body.data!.id;
}

describe("Memory pages API routes", () => {
  let app: TestApp;

  beforeEach(async () => {
    await openAppRuntime();
    await resetAppTables();
    app = createTestApp();
  });

  afterEach(closeAppRuntime);

  it("saves shared USER.md, shared topics, and per-bot MEMORY.md + topics, then lists and exports them", async () => {
    const botA = await seedBot(app, "Alpha");
    const botB = await seedBot(app, "Beta");

    const userRes = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: { scope: "owner", path: "USER.md", content: "- Prefers pnpm over npm" },
      token: ownerToken,
    });
    expect(userRes.status).toBe(200);
    expect(userRes.body.data?.page).toMatchObject({
      scope: "owner",
      botId: null,
      path: "USER.md",
      content: "- Prefers pnpm over npm",
      revision: 1,
      lastSource: "user",
    });

    const sharedTopic = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: { scope: "owner", path: "shared/writing.md", content: "- Keep answers crisp." },
      token: ownerToken,
    });
    expect(sharedTopic.status).toBe(200);

    const botMem = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: {
        scope: "bot",
        botId: botA,
        path: "MEMORY.md",
        content: "- Deploys staging on port 4100",
      },
      token: ownerToken,
    });
    expect(botMem.status).toBe(200);
    expect(botMem.body.data?.page.botId).toBe(botA);

    const listed = await api<MemoryPagesResponse>(app, "/api/v1/memory/pages", {
      token: ownerToken,
    });
    expect(listed.status).toBe(200);
    expect(listed.body.data?.ownerPages.map((p) => p.path)).toEqual([
      "USER.md",
      "shared/writing.md",
    ]);
    expect(listed.body.data?.botPages[botA]?.map((p) => p.path)).toEqual(["MEMORY.md"]);
    expect(listed.body.data?.botPages[botB]).toEqual([]);

    const exported = await api<MemoryExportResponse>(app, "/api/v1/memory/export", {
      token: ownerToken,
    });
    expect(exported.status).toBe(200);
    expect(exported.body.data?.pageCount).toBe(3);
    expect(exported.body.data?.markdown).toContain("# USER.md");
    expect(exported.body.data?.markdown).toContain("# shared/writing.md");
    expect(exported.body.data?.markdown).toContain("## MEMORY.md");
  });

  it("enforces budgets, path validation, optimistic concurrency, and secret redaction", async () => {
    const botId = await seedBot(app);

    const badPath = await api(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: { scope: "owner", path: "../etc/passwd", content: "nope" },
      token: ownerToken,
    });
    expect(badPath.status).toBe(400);

    const overBudget = await api(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: {
        scope: "owner",
        path: "USER.md",
        content: "x".repeat(MEMORY_PAGE_LIMITS.userMd + 10),
      },
      token: ownerToken,
    });
    expect(overBudget.status).toBe(400);

    const secretSave = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: {
        scope: "bot",
        botId,
        path: "MEMORY.md",
        content: "- Token is sk-live-1234567890abcdefghijklmnop",
      },
      token: ownerToken,
    });
    expect(secretSave.status).toBe(200);
    expect(secretSave.body.data?.redacted).toBe(true);
    expect(secretSave.body.data?.page.content).not.toContain("sk-live-");

    const stale = await api(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: {
        scope: "bot",
        botId,
        path: "MEMORY.md",
        content: "- Updated v2",
        expectedRevision: 99,
      },
      token: ownerToken,
    });
    expect(stale.status).toBe(409);
  });

  it("records revision history, supports one-click undo, soft-deletes topics, and 404s unknown IDs", async () => {
    const botId = await seedBot(app);

    const v1 = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: { scope: "bot", botId, path: "topics/deploy.md", content: "- Port 4100" },
      token: ownerToken,
    });
    const pageId = v1.body.data!.page.id;

    const v2 = await api<MemoryPageSaveResult>(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: {
        scope: "bot",
        botId,
        path: "topics/deploy.md",
        content: "- Port 4200",
        expectedRevision: 1,
      },
      token: ownerToken,
    });
    expect(v2.body.data?.page.revision).toBe(2);

    const revs = await api<MemoryPageRevisionsResponse>(
      app,
      `/api/v1/memory/pages/${pageId}/revisions`,
      { token: ownerToken },
    );
    expect(revs.status).toBe(200);
    expect(revs.body.data?.revisions.map((r) => r.revision)).toEqual([2, 1]);

    const undone = await api<MemoryPageSaveResult>(app, `/api/v1/memory/pages/${pageId}/undo`, {
      method: "POST",
      token: ownerToken,
    });
    expect(undone.status).toBe(200);
    expect(undone.body.data?.page.content).toBe("- Port 4100");
    expect(undone.body.data?.page.lastSource).toBe("undo");

    const del = await api<{ deleted: true }>(app, `/api/v1/memory/pages/${pageId}`, {
      method: "DELETE",
      token: ownerToken,
    });
    expect(del.status).toBe(200);
    expect(del.body.data).toEqual({ deleted: true });

    expect(
      (await api(app, "/api/v1/memory/pages/missing-id/revisions", { token: ownerToken })).status,
    ).toBe(404);
    expect(
      (await api(app, "/api/v1/memory/pages/missing-id", { method: "DELETE", token: ownerToken }))
        .status,
    ).toBe(404);
  });

  it("lazily seeds MEMORY.md from active legacy rows and blocks guests from all memory routes", async () => {
    const botId = await seedBot(app);
    await db.insert(memories).values([
      { botId, text: "Uses Vite+", category: "preference", status: "active" },
      { botId, text: "Deleted fact", category: "fact", status: "deleted" },
    ]);

    const listed = await api<MemoryPagesResponse>(app, "/api/v1/memory/pages", {
      token: ownerToken,
    });
    expect(listed.body.data?.botPages[botId]?.[0]?.content).toBe("- Uses Vite+");

    await db.insert(guests).values({ userId: GUEST_ID, invitedBy: OWNER_ID });
    const guestList = await api(app, "/api/v1/memory/pages", { token: guestToken });
    expect(guestList.status).toBe(403);
    const guestSave = await api(app, "/api/v1/memory/pages", {
      method: "PUT",
      json: { scope: "owner", path: "USER.md", content: "hacked" },
      token: guestToken,
    });
    expect(guestSave.status).toBe(403);
  });
});
