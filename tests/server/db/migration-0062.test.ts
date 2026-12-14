import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createAppDb, sqliteConnection } from "../../../apps/web/src/server/db";
import { FIXED_NOW } from "../../test-clock";

const MIGRATIONS = "apps/web/drizzle";
const T = Date.parse(FIXED_NOW);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "migration-0062-"));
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

describe("migration 0062", () => {
  it("turns a project chat into an ordinary bot that keeps its chats and gains no connection or skill, and drops the Code tables", () => {
    const file = path.join(dir, "app.db");
    const before = createAppDb(`file:${file}`, {
      migrationsFolder: migrationsBefore("0062_t3code_only"),
    });
    const old = sqliteConnection(before);
    old
      .prepare(
        "INSERT INTO code_projects (id, name, repo_owner, repo_name, base_branch, checkout_path, default_instance_id, created_at, updated_at) VALUES ('p1', 'site', 'me', 'site', 'main', '/w', 'native', ?, ?)",
      )
      .run(T, T);
    const bot = old.prepare(
      "INSERT INTO bots (id, name, project_id, conversation_id, chat_started_at, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    bot.run("project", "site", "p1", "1", T, T, T, T);
    bot.run("plain", "Ops", null, "2", T, T, T, T);
    old
      .prepare(
        "INSERT INTO bot_chats (id, bot_id, conversation_id, started_at, ended_at, title) VALUES ('c1', 'project', '1', ?, ?, 'Ship it')",
      )
      .run(T, T);
    const connection = old.prepare(
      "INSERT INTO connections (id, name, slug, url, all_bots, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    connection.run("ticked", "Ticked", "ticked", "https://a.example", 1, T, T);
    connection.run("unticked", "Unticked", "unticked", "https://b.example", 1, T, T);
    connection.run("narrow", "Narrow", "narrow", "https://c.example", 0, T, T);
    old
      .prepare(
        "INSERT INTO bot_connections (bot_id, connection_id, enabled, created_at) VALUES ('project', 'ticked', 1, ?)",
      )
      .run(T);
    const skill = old.prepare(
      "INSERT INTO skills (id, name, description, body, all_bots, created_at, updated_at) VALUES (?, ?, ?, '', ?, ?, ?)",
    );
    skill.run("report", "report", "Report", 1, T, T);
    skill.run("deploy", "deploy", "Deploy", 0, T, T);
    old
      .prepare(
        "INSERT INTO tasks (id, title, code_engine, created_at, updated_at) VALUES ('t1', 'Fix the header', 't3code', ?, ?)",
      )
      .run(T, T);
    old
      .prepare(
        "INSERT INTO code_handoffs (id, bot_id, task, idempotency_key, status, created_at) VALUES ('h1', 'plain', 'Old work', 'k1', 'running', ?)",
      )
      .run(T);
    const kv = old.prepare("INSERT INTO kv (key, value) VALUES (?, ?)");
    kv.run("CODE_GITHUB:app", "{}");
    kv.run("OPTION:appName", "Mine");
    old.close();

    const after = sqliteConnection(createAppDb(`file:${file}`, { migrationsFolder: MIGRATIONS }));
    const rows = (sql: string) => after.prepare(sql).raw().all();

    expect(rows("SELECT id, name FROM bots ORDER BY id")).toEqual([
      ["plain", "Ops"],
      ["project", "site"],
    ]);
    expect(rows("SELECT name FROM pragma_table_info('bots') WHERE name = 'project_id'")).toEqual(
      [],
    );
    expect(rows("SELECT id, bot_id, title FROM bot_chats")).toEqual([["c1", "project", "Ship it"]]);
    expect(
      rows("SELECT bot_id, connection_id, enabled FROM bot_connections ORDER BY connection_id"),
    ).toEqual([
      ["project", "ticked", 1],
      ["project", "unticked", 0],
    ]);
    expect(rows("SELECT bot_id, skill_id, enabled FROM bot_skills")).toEqual([
      ["project", "report", 0],
    ]);
    expect(rows("SELECT id, title FROM tasks")).toEqual([["t1", "Fix the header"]]);
    expect(rows("SELECT name FROM pragma_table_info('tasks') WHERE name = 'code_engine'")).toEqual(
      [],
    );
    expect(rows("SELECT name FROM sqlite_master WHERE name LIKE 'code_%'")).toEqual([]);
    expect(rows("SELECT key FROM kv")).toEqual([["OPTION:appName"]]);
    expect(rows("SELECT count(*) FROM handoffs")).toEqual([[0]]);
    expect(rows("SELECT count(*) FROM handoff_runs")).toEqual([[0]]);
    after.close();
  });
});
