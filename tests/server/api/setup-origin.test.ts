import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { config } from "@groot/core/config";
import { env } from "@groot/core/env";
import { applySavedOrigin } from "../../../apps/web/src/server/env";
import { useFreshTestDatabase } from "../fixtures/test-db";
import { api, createTestApp } from "../helpers";

const app = createTestApp();
const payload = { email: "owner@example.com", password: "long-enough-pw", name: "Owner" };
const before = { origin: env.ORIGIN, rpId: env.RP_ID, passkey: { ...config.passkey } };

beforeEach(useFreshTestDatabase);
afterEach(() => {
  vi.unstubAllEnvs();
  env.ORIGIN = before.origin;
  env.RP_ID = before.rpId;
  config.passkey = { ...before.passkey };
});

describe("first-run setup with no ORIGIN set", () => {
  it("takes ORIGIN from the browser that makes the first account, and keeps it", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "origin-"));
    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("DATA_DIR", dir);
      vi.stubEnv("DATABASE_URL", "");
      vi.stubEnv("ORIGIN", "");
      const created = await api(app, "/api/v1/auth/setup", {
        method: "POST",
        json: payload,
        headers: { origin: "https://agents.example.com", host: "agents.example.com" },
      });
      expect(created.status).toBe(201);
      expect(env.ORIGIN).toBe("https://agents.example.com");
      expect(config.passkey).toMatchObject({
        origin: "https://agents.example.com",
        rpId: "agents.example.com",
      });
      expect(JSON.parse(readFileSync(path.join(dir, "secrets.json"), "utf8"))).toMatchObject({
        ORIGIN: "https://agents.example.com",
      });

      const next: NodeJS.ProcessEnv = { NODE_ENV: "production", DATA_DIR: dir };
      applySavedOrigin(next);
      expect(next.ORIGIN).toBe("https://agents.example.com");

      const set: NodeJS.ProcessEnv = {
        NODE_ENV: "production",
        DATA_DIR: dir,
        ORIGIN: "https://other.example.com",
      };
      applySavedOrigin(set);
      expect(set.ORIGIN).toBe("https://other.example.com");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("ignores an Origin that is not the host the request came to", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "origin-"));
    try {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("DATA_DIR", dir);
      vi.stubEnv("DATABASE_URL", "");
      vi.stubEnv("ORIGIN", "");
      const created = await api(app, "/api/v1/auth/setup", {
        method: "POST",
        json: payload,
        headers: { origin: "https://attacker.example", host: "agents.example.com" },
      });
      expect(created.status).toBe(201);
      expect(env.ORIGIN).toBe(before.origin);
      expect(existsSync(path.join(dir, "secrets.json"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
