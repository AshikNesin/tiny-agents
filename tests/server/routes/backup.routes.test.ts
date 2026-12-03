import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  clearStepUpsForTests,
  issueStepUp,
} from "../../../apps/web/src/server/api/vault/vault.stepup";
import { createTestApp, signIn } from "../helpers";

const app = createTestApp();

afterEach(() => {
  clearStepUpsForTests();
  vi.unstubAllEnvs();
});

describe("backup routes", () => {
  it("refuses a download without a fresh step-up", async () => {
    const { token } = await signIn(app);
    const res = await app.request("/api/v1/backup", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(403);
  });

  it("downloads a zip with copies of both databases", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "backup-agent-"));
    const agentDb = path.join(dir, "agent.db");
    const agent = new DatabaseSync(agentDb);
    agent.exec("CREATE TABLE notes (body TEXT); INSERT INTO notes VALUES ('agent-store-marker')");
    agent.close();
    vi.stubEnv("AGENT_DB_PATH", agentDb);
    const { token, user, email } = await signIn(app);
    const res = await app.request("/api/v1/backup", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "X-Vault-Step-Up": issueStepUp(user.id).token,
      },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="tiny-agents-backup-\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const appDb = Buffer.from(files["app.db"]!);
    expect(appDb.subarray(0, 15).toString()).toBe("SQLite format 3");
    expect(appDb.includes(Buffer.from(email))).toBe(true);
    expect(Buffer.from(files["agent.db"]!).includes(Buffer.from("agent-store-marker"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
});
