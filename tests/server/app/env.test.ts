import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { parseEnv } from "@groot/core/env";
import {
  agentDbPath,
  appEnv,
  applyGeneratedSecrets,
  browserProfilesDir,
  productionDataDir,
} from "../../../apps/web/src/server/env";
import { bootEnv } from "../../../scripts/prod-smoke.mjs";
import { secretKeyProblem } from "../../../apps/web/src/server/crypto/secret-box";

describe("appEnv", () => {
  it("reads a value an env file wrapped in quotes as the value inside them", () => {
    const env = appEnv({
      AGENT_DB_PATH: '"/data/agent.db"',
      DATA_DIR: "'/data'",
      TZ: ' "Asia/Kolkata" ',
      AUTH_RATE_LIMIT_MAX: '"20"',
    });
    expect(env.AGENT_DB_PATH).toBe("/data/agent.db");
    expect(env.DATA_DIR).toBe("/data");
    expect(env.TZ).toBe("Asia/Kolkata");
    expect(env.AUTH_RATE_LIMIT_MAX).toBe(20);
  });

  it("treats a value that is only quotes or spaces as unset", () => {
    const env = appEnv({ SANDBOX_HOST: '""', SANDBOX_USER: "   " });
    expect(env.SANDBOX_HOST).toBeUndefined();
    expect(env.SANDBOX_USER).toBeUndefined();
  });

  it("keeps quotes that do not wrap the whole value", () => {
    expect(appEnv({ OP_VAULT_ID: `"a"b"` }).OP_VAULT_ID).toBe(`a"b`);
    expect(appEnv({ OP_VAULT_ID: `"ab'` }).OP_VAULT_ID).toBe(`"ab'`);
  });
});

describe("agent database path", () => {
  it("puts a quoted AGENT_DB_PATH on the data volume, not in a directory named by a quote", () => {
    expect(agentDbPath({ AGENT_DB_PATH: '"/data/agent.db"' })).toBe("/data/agent.db");
    expect(agentDbPath({ AGENT_DB_PATH: '"file:/data/agent.db"' })).toBe("/data/agent.db");
  });

  it("reads a quoted DATA_DIR as the production data directory", () => {
    expect(productionDataDir({ DATA_DIR: '"/mnt/volume"' })).toBe("/mnt/volume");
  });
});

describe("browser profiles directory", () => {
  it("keeps the server browser's profiles on the production data volume", () => {
    expect(browserProfilesDir(appEnv({ NODE_ENV: "production" }))).toBe("/data/browser-profiles");
    expect(browserProfilesDir(appEnv({ NODE_ENV: "production", DATA_DIR: "/mnt/volume" }))).toBe(
      "/mnt/volume/browser-profiles",
    );
  });

  it("uses BROWSER_PROFILES_DIR when it is set", () => {
    expect(
      browserProfilesDir(appEnv({ NODE_ENV: "production", BROWSER_PROFILES_DIR: "/srv/profiles" })),
    ).toBe("/srv/profiles");
  });

  it("keeps the local data folder outside production", () => {
    expect(browserProfilesDir(appEnv({ NODE_ENV: "development" }))).toBe("./data/browser-profiles");
  });
});

describe("generated secrets", () => {
  const dataDir = () => mkdtempSync(path.join(tmpdir(), "secrets-"));
  const NO_KEYCHAIN = { SECRETS_DISABLE_OS_KEYCHAIN: "1" };

  it("makes the production secrets once, keeps them in the data folder, and boots with them", () => {
    const dir = dataDir();
    const first: NodeJS.ProcessEnv = { NODE_ENV: "production", DATA_DIR: dir, ...NO_KEYCHAIN };
    applyGeneratedSecrets(first);
    expect(first.JWT_SECRET_KEY?.length).toBeGreaterThanOrEqual(32);
    expect(first.ADMIN_AUTH_KEY?.length).toBeGreaterThanOrEqual(32);
    expect(first.SECRETS_KEY).toBeDefined();
    expect(secretKeyProblem(first.SECRETS_KEY)).toBeUndefined();
    expect(statSync(path.join(dir, "secrets.json")).mode & 0o777).toBe(0o600);
    expect(() => parseEnv({ ...first, ORIGIN: "https://app.example.com" })).not.toThrow();

    const second: NodeJS.ProcessEnv = { NODE_ENV: "production", DATA_DIR: dir, ...NO_KEYCHAIN };
    applyGeneratedSecrets(second);
    expect(second.JWT_SECRET_KEY).toBe(first.JWT_SECRET_KEY);
    expect(second.ADMIN_AUTH_KEY).toBe(first.ADMIN_AUTH_KEY);
    expect(second.SECRETS_KEY).toBe(first.SECRETS_KEY);
    rmSync(dir, { recursive: true });
  });

  it("boots the production smoke's env, which sets no secrets, with the ones it makes", () => {
    const dir = dataDir();
    const vars: NodeJS.ProcessEnv = bootEnv({
      work: dir,
      data: dir,
      base: "http://localhost:1",
      port: 1,
    });
    Object.assign(vars, NO_KEYCHAIN);
    expect(vars.JWT_SECRET_KEY).toBeUndefined();
    applyGeneratedSecrets(vars);
    expect(parseEnv(vars).NODE_ENV).toBe("production");
    rmSync(dir, { recursive: true });
  });

  it("keeps secrets set in the environment and makes no file for them", () => {
    const dir = dataDir();
    const set = {
      JWT_SECRET_KEY: "j".repeat(40),
      ADMIN_AUTH_KEY: "a".repeat(40),
      SECRETS_KEY: '"mine"',
    };
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      DATA_DIR: dir,
      ...NO_KEYCHAIN,
      ...set,
    };
    applyGeneratedSecrets(env);
    expect(env).toEqual({ NODE_ENV: "production", DATA_DIR: dir, ...NO_KEYCHAIN, ...set });
    expect(existsSync(path.join(dir, "secrets.json"))).toBe(false);
    rmSync(dir, { recursive: true });
  });

  it("keeps the file beside the database when DATABASE_URL puts it on another volume", () => {
    const dir = dataDir();
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      ...NO_KEYCHAIN,
      DATABASE_URL: `file:${path.join(dir, "app.db")}`,
      DATA_DIR: path.join(dir, "elsewhere"),
    };
    applyGeneratedSecrets(env);
    expect(existsSync(path.join(dir, "secrets.json"))).toBe(true);
    expect(existsSync(path.join(dir, "elsewhere"))).toBe(false);
    rmSync(dir, { recursive: true });
  });

  it("makes an older file private when it adds a secret to it", () => {
    const dir = dataDir();
    writeFileSync(path.join(dir, "secrets.json"), '{"SECRETS_KEY":"x"}', { mode: 0o644 });
    const env: NodeJS.ProcessEnv = { NODE_ENV: "production", DATA_DIR: dir, ...NO_KEYCHAIN };
    applyGeneratedSecrets(env);
    expect(env.SECRETS_KEY).toBe("x");
    expect(statSync(path.join(dir, "secrets.json")).mode & 0o777).toBe(0o600);
    rmSync(dir, { recursive: true });
  });

  it("makes only the secrets key in development, and nothing in tests", () => {
    const dir = dataDir();
    const dev: NodeJS.ProcessEnv = { NODE_ENV: "development", DATA_DIR: dir, ...NO_KEYCHAIN };
    applyGeneratedSecrets(dev);
    expect(Object.keys(dev).sort()).toEqual([
      "DATA_DIR",
      "NODE_ENV",
      "SECRETS_DISABLE_OS_KEYCHAIN",
      "SECRETS_KEY",
    ]);
    const quiet = dataDir();
    const test: NodeJS.ProcessEnv = { NODE_ENV: "test", DATA_DIR: quiet };
    applyGeneratedSecrets(test);
    expect(test.SECRETS_KEY).toBeUndefined();
    expect(existsSync(path.join(quiet, "secrets.json"))).toBe(false);
    rmSync(dir, { recursive: true });
    rmSync(quiet, { recursive: true });
  });
});
