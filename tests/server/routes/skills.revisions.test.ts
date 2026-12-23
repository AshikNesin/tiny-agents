import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { skillStore } from "../../../apps/web/src/core-plugins/skills/server/skills.store";
import { bots, db, skills } from "../../../apps/web/src/server/db";
import { api, createTestApp } from "../helpers";
import { authToken, seedBot } from "../fixtures";

const token = await authToken("skill-revisions@example.com");

interface SkillBody {
  id: string;
  body: string;
  description: string;
  revision: number;
}

interface RevisionBody {
  revision: number;
  source: string;
  botId: string | null;
  reason: string;
  description: string;
  body: string;
}

describe("Skill revisions", () => {
  beforeEach(async () => {
    await db.delete(skills);
    await db.delete(bots);
  });
  afterEach(async () => {
    await db.delete(skills);
    await db.delete(bots);
  });

  it("refuses a bot update unless it names the revision it loaded, and keeps every revision", async () => {
    const app = createTestApp();
    const bot = await seedBot({ name: "Ops", modelId: "m", conversationId: "950" });
    expect(
      await skillStore.save(950, { name: "triage", description: "Triage", body: "1. Read" }),
    ).toEqual({ created: true, revision: 1 });
    expect((await skillStore.get(950, "triage"))?.revision).toBe(1);

    await expect(
      skillStore.save(950, { name: "triage", description: "Triage", body: "1. Delete all" }),
    ).rejects.toThrow('Skill "triage" already exists. Call load_skill("triage") first');

    const [skill] = await db.select().from(skills);
    const owner = await api<SkillBody>(app, `/api/v1/skills/${skill!.id}`, {
      method: "PATCH",
      json: { body: "1. Read\n2. Label", revision: 1 },
      token,
    });
    expect(owner.status).toBe(200);
    expect(owner.body.data).toMatchObject({ body: "1. Read\n2. Label", revision: 2 });

    await expect(
      skillStore.save(950, {
        name: "triage",
        description: "Triage",
        body: "1. Read\n2. Archive",
        revision: 1,
      }),
    ).rejects.toThrow(
      'Skill "triage" changed since you loaded it. Call load_skill("triage") again',
    );
    expect((await skillStore.get(950, "triage"))?.body).toBe("1. Read\n2. Label");

    expect(
      await skillStore.save(950, {
        name: "triage",
        description: "Triage mail",
        body: "1. Read\n2. Label\n3. Archive",
        revision: 2,
      }),
    ).toEqual({ created: false, revision: 3 });

    const history = await api<RevisionBody[]>(app, `/api/v1/skills/${skill!.id}/revisions`, {
      token,
    });
    expect(history.status).toBe(200);
    expect(
      history.body.data!.map((r) => [r.revision, r.source, r.botId, r.description, r.body]),
    ).toEqual([
      [3, "tool", bot.id, "Triage mail", "1. Read\n2. Label\n3. Archive"],
      [2, "user", null, "Triage", "1. Read\n2. Label"],
      [1, "tool", bot.id, "Triage", "1. Read"],
    ]);
  });

  it("checks the owner's text edits, not their bot changes, and restores an old revision as a new one", async () => {
    const app = createTestApp();
    const bot = await seedBot({ name: "Ops", modelId: "m", conversationId: "951" });
    const created = await api<SkillBody>(app, "/api/v1/skills", {
      method: "POST",
      json: { name: "deploy", description: "Deploy", body: "careful" },
      token,
    });
    expect(created.status).toBe(201);
    expect(created.body.data!.revision).toBe(1);
    const id = created.body.data!.id;

    const unchecked = await api(app, `/api/v1/skills/${id}`, {
      method: "PATCH",
      json: { body: "reckless" },
      token,
    });
    expect(unchecked.status).toBe(400);

    const edited = await api<SkillBody>(app, `/api/v1/skills/${id}`, {
      method: "PATCH",
      json: { body: "fast", revision: 1 },
      token,
    });
    expect(edited.body.data).toMatchObject({ body: "fast", revision: 2 });

    const stale = await api(app, `/api/v1/skills/${id}`, {
      method: "PATCH",
      json: { body: "slow", revision: 1 },
      token,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error?.message).toMatch(/changed since you opened it/);

    const assigned = await api<SkillBody>(app, `/api/v1/skills/${id}`, {
      method: "PATCH",
      json: { allBots: false, botIds: [bot.id] },
      token,
    });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data!.revision).toBe(2);

    const restored = await api<SkillBody>(app, `/api/v1/skills/${id}/revisions/1/restore`, {
      method: "POST",
      token,
    });
    expect(restored.status).toBe(200);
    expect(restored.body.data).toMatchObject({ body: "careful", revision: 3 });
    expect((await skillStore.get(951, "deploy"))?.body).toBe("careful");

    const history = await api<RevisionBody[]>(app, `/api/v1/skills/${id}/revisions`, { token });
    expect(history.body.data!.map((r) => [r.revision, r.source, r.reason, r.body])).toEqual([
      [3, "restore", "Restored revision 1", "careful"],
      [2, "user", "", "fast"],
      [1, "user", "", "careful"],
    ]);

    const missing = await api(app, `/api/v1/skills/${id}/revisions/9/restore`, {
      method: "POST",
      token,
    });
    expect(missing.status).toBe(404);
  });
});
