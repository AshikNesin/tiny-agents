import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import * as schema from "../../../apps/web/src/server/db/schema";
import { createAppDb, sqliteConnection } from "../../../apps/web/src/server/db";
import { FIXED_NOW } from "../../test-clock";

const MIGRATIONS = "apps/web/drizzle";
const T = Date.parse(FIXED_NOW);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "migration-0047-"));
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

describe("migration 0047", () => {
  it("starts every existing skill at revision 1 with its current text kept as that revision", async () => {
    const file = path.join(dir, "app.db");
    const before = createAppDb(`file:${file}`, {
      migrationsFolder: migrationsBefore("0047_skill_revisions"),
    });
    const old = sqliteConnection(before);
    old
      .prepare(
        "INSERT INTO skills (id, name, description, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("s1", "deploy", "Deploy the app", "Be careful", T - 1000, T);
    old.close();

    const after = createAppDb(`file:${file}`, { migrationsFolder: MIGRATIONS });
    const [skill] = await after.select().from(schema.skills);
    expect(skill!.revision).toBe(1);
    const revisions = await after.select().from(schema.skillRevisions);
    expect(
      revisions.map((r) => [r.skillId, r.revision, r.source, r.description, r.body, r.createdAt]),
    ).toEqual([["s1", 1, "migration", "Deploy the app", "Be careful", new Date(T)]]);
    sqliteConnection(after).close();
  });
});
