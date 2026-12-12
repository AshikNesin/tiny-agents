import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import * as schema from "../../../apps/web/src/server/db/schema";
import { createAppDb, sqliteConnection } from "../../../apps/web/src/server/db";

const MIGRATIONS = "apps/web/drizzle";
const T = 1_700_000_000_000;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "migration-0049-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function migrationsBefore(tag: string): string {
  const folder = path.join(dir, "drizzle");
  cpSync(MIGRATIONS, folder, { recursive: true });
  const journalPath = path.join(folder, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { tag: string }[];
  };
  const stop = journal.entries.findIndex((entry) => entry.tag === tag);
  writeFileSync(
    journalPath,
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, stop) }),
  );
  return folder;
}

async function migrated(seed: (db: ReturnType<typeof sqliteConnection>) => void) {
  const file = path.join(dir, "app.db");
  const before = createAppDb(`file:${file}`, {
    migrationsFolder: migrationsBefore("0049_artifact_files_bot_scope"),
  });
  const old = sqliteConnection(before);
  seed(old);
  old.close();
  return createAppDb(`file:${file}`, { migrationsFolder: MIGRATIONS });
}

const insertBot = (
  db: ReturnType<typeof sqliteConnection>,
  id: string,
  permissions: Record<string, string>,
) =>
  db
    .prepare(
      "INSERT INTO bots (id, name, conversation_id, tool_permissions, chat_started_at, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(id, id, `conv-${id}`, JSON.stringify(permissions), T, T, T, T);

describe("migration 0049", () => {
  it("carries stored tool permissions to the new names, keeping the stricter where two merge", async () => {
    const after = await migrated((db) => {
      insertBot(db, "b1", { create_artifact: "allow", rewrite_artifact: "ask", exec: "ask" });
      insertBot(db, "b2", { list_artifacts: "off", edit_artifact: "ask" });
      insertBot(db, "b3", {});
    });
    const rows = await after
      .select({ id: schema.bots.id, permissions: schema.bots.toolPermissions })
      .from(schema.bots);
    expect(Object.fromEntries(rows.map((r) => [r.id, JSON.parse(r.permissions)]))).toEqual({
      b1: { artifact_write: "ask", exec: "ask" },
      b2: { artifact_read: "off", artifact_edit: "ask" },
      b3: {},
    });
    sqliteConnection(after).close();
  });

  it("names older artifacts from their slug and kind, and lets their chat keep writing them", async () => {
    const after = await migrated((db) => {
      insertBot(db, "b1", {});
      const insert = db.prepare(
        "INSERT INTO artifacts (id, bot_id, conversation_id, slug, title, kind, language, head_seq, created_at, updated_at) VALUES (?, 'b1', 'conv-b1', ?, 'T', ?, ?, ?, ?, ?)",
      );
      insert.run("a1", "trip-plan", "markdown", null, 3, T, T);
      insert.run("a2", "parser", "code", "python", 1, T, T);
    });
    const named = await after
      .select({ id: schema.artifacts.id, name: schema.artifacts.name })
      .from(schema.artifacts);
    expect(named.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "a1", name: "trip-plan.md" },
      { id: "a2", name: "parser.python" },
    ]);
    const seen = await after.select().from(schema.artifactSeen);
    expect(seen.sort((a, b) => a.artifactId.localeCompare(b.artifactId))).toEqual([
      { artifactId: "a1", conversationId: "conv-b1", seq: 3 },
      { artifactId: "a2", conversationId: "conv-b1", seq: 1 },
    ]);
    sqliteConnection(after).close();
  });
});
