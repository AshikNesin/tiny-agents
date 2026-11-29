import { describe, expect, it } from "vite-plus/test";
import { agentDbPath, appEnv, productionDataDir } from "../../../apps/web/src/server/env";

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
