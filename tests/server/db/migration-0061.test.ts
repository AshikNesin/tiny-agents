import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createAppDb, sqliteConnection } from "../../../apps/web/src/server/db";
import { FIXED_NOW } from "../../test-clock";

const MIGRATIONS = "apps/web/drizzle";
const DROPS_THE_CODE_TABLES = "0062_t3code_only";
const T = Date.parse(FIXED_NOW);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "migration-0061-"));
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

describe("migration 0061", () => {
  it("removes Claude plan accounts, leaves their bots with no model, and moves Claude Code and Amp projects to Native", () => {
    const file = path.join(dir, "app.db");
    const before = createAppDb(`file:${file}`, {
      migrationsFolder: migrationsBefore("0061_remove_claude_and_amp"),
    });
    const old = sqliteConnection(before);
    const provider = old.prepare(
      "INSERT INTO providers (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    );
    provider.run("plan", "Claude plan", "claude-plan", T, T);
    provider.run("anth", "Anthropic", "anthropic", T, T);
    const model = old.prepare(
      "INSERT INTO models (id, provider_id, upstream_id, name, source, context_window, max_output_tokens, image_input, reasoning, created_at, updated_at) VALUES (?, ?, ?, ?, 'discovered', 200000, 32000, 1, 1, ?, ?)",
    );
    model.run("plan-sonnet", "plan", "claude-sonnet-4-6", "Sonnet (plan)", T, T);
    model.run("api-sonnet", "anth", "claude-sonnet-4-6", "Sonnet", T, T);
    const bot = old.prepare(
      "INSERT INTO bots (id, name, model_ref, conversation_id, chat_started_at, last_activity_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    bot.run("on-plan", "On the plan", "plan-sonnet", "1", T, T, T, T);
    bot.run("on-api", "On the API", "api-sonnet", "2", T, T, T, T);
    const role = old.prepare(
      "INSERT INTO model_roles (role, model_id, created_at, updated_at) VALUES (?, ?, ?, ?)",
    );
    role.run("bot_default", "plan-sonnet", T, T);
    role.run("chat_title", "api-sonnet", T, T);
    const project = old.prepare(
      "INSERT INTO code_projects (id, name, repo_owner, repo_name, base_branch, checkout_path, default_instance_id, default_model, created_at, updated_at) VALUES (?, ?, 'me', ?, 'main', '/w', ?, ?, ?, ?)",
    );
    project.run("p-claude", "web", "web", "claude-code", "claude-opus", T, T);
    project.run("p-t3", "api", "api", "t3code", "gpt-5", T, T);
    project.run("p-amp", "docs", "docs", "amp", null, T, T);
    old
      .prepare("UPDATE code_projects SET settings = ? WHERE id = ?")
      .run('{"workers":{"amp":"acme/docs","t3code":"thread-1"}}', "p-amp");
    const option = old.prepare("INSERT INTO kv (key, value) VALUES (?, ?)");
    option.run("OPTION:ampAccessToken", '"sealed"');
    option.run("OPTION:t3codeUrl", '"https://t3.example.com"');
    old
      .prepare(
        "INSERT INTO code_threads (id, instance_id, native_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("claude-code:s1", "claude-code", "s1", T, T);
    old
      .prepare(
        "INSERT INTO code_threads (id, instance_id, native_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("amp:T-1", "amp", "T-1", T, T);
    old.close();

    const after = sqliteConnection(
      createAppDb(`file:${file}`, { migrationsFolder: migrationsBefore(DROPS_THE_CODE_TABLES) }),
    );
    expect(after.prepare("SELECT id FROM providers ORDER BY id").all()).toEqual([{ id: "anth" }]);
    expect(after.prepare("SELECT id FROM models ORDER BY id").all()).toEqual([
      { id: "api-sonnet" },
    ]);
    expect(after.prepare("SELECT id, model_ref FROM bots ORDER BY id").all()).toEqual([
      { id: "on-api", model_ref: "api-sonnet" },
      { id: "on-plan", model_ref: null },
    ]);
    expect(after.prepare("SELECT role, model_id FROM model_roles").all()).toEqual([
      { role: "chat_title", model_id: "api-sonnet" },
    ]);
    expect(
      after
        .prepare("SELECT id, default_instance_id, default_model FROM code_projects ORDER BY id")
        .all(),
    ).toEqual([
      { id: "p-amp", default_instance_id: "pi", default_model: null },
      { id: "p-claude", default_instance_id: "pi", default_model: null },
      { id: "p-t3", default_instance_id: "t3code", default_model: "gpt-5" },
    ]);
    expect(after.prepare("SELECT settings FROM code_projects WHERE id = 'p-amp'").get()).toEqual({
      settings: '{"workers":{"t3code":"thread-1"}}',
    });
    expect(
      after.prepare("SELECT key FROM kv WHERE key LIKE 'OPTION:%' ORDER BY key").all(),
    ).toEqual([{ key: "OPTION:t3codeUrl" }]);
    expect(after.prepare("SELECT id, instance_id FROM code_threads ORDER BY id").all()).toEqual([
      { id: "amp:T-1", instance_id: "amp" },
      { id: "claude-code:s1", instance_id: "claude-code" },
    ]);
  });
});
