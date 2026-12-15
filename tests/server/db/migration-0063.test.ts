import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createAppDb, sqliteConnection } from "../../../apps/web/src/server/db";
import { FIXED_NOW } from "../../test-clock";

const T = Date.parse(FIXED_NOW);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "migration-0063-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function migrationsBefore(tag: string): string {
  const folder = path.join(dir, "drizzle");
  cpSync("apps/web/drizzle", folder, { recursive: true });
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

describe("migration 0063", () => {
  it("turns the fallback flag into the default bot and keeps every bot", () => {
    const file = path.join(dir, "app.db");
    const old = sqliteConnection(
      createAppDb(`file:${file}`, {
        migrationsFolder: migrationsBefore("0063_default_bot"),
      }),
    );
    const bot = old.prepare(
      "INSERT INTO bots (id, name, conversation_id, chat_started_at, last_activity_at, home, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    bot.run("home", "Home", "1", T, T, 1, T, T);
    bot.run("chief", "Chief", "2", T, T, 0, T, T);
    old.close();

    const after = sqliteConnection(
      createAppDb(`file:${file}`, { migrationsFolder: "apps/web/drizzle" }),
    );

    expect(after.prepare("SELECT id, name, is_default FROM bots ORDER BY id").all()).toEqual([
      { id: "chief", name: "Chief", is_default: 0 },
      { id: "home", name: "Home", is_default: 1 },
    ]);
    after.close();
  });
});
