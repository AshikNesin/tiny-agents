import { afterEach, beforeAll, describe, expect, it } from "vite-plus/test";
import { eq, like } from "drizzle-orm";
import { db, kv } from "../../../apps/web/src/server/db";
import { buildHarnesses } from "../../../apps/web/src/server/api/code/code.registry";
import type { OptionsData } from "../../../apps/web/src/shared/api/options";
import { api, createTestApp } from "../helpers";
import { authToken } from "../fixtures";

const app = createTestApp();
let token: string;

beforeAll(async () => {
  token = await authToken("worker-settings-test@example.com");
});

afterEach(() => {
  db.delete(kv).where(like(kv.key, "OPTION:%")).run();
});

const save = (key: string, value: string) =>
  api<OptionsData>(app, `/api/v1/options/${key}`, { method: "PUT", token, json: { value } });

const statusOf = (id: string) =>
  buildHarnesses()
    .find((harness) => harness.id === id)
    ?.status();

describe("outside worker settings", () => {
  it("lists a worker's settings on the code workers card, and Amp is off until its token is saved", async () => {
    const listed = await api<OptionsData>(app, "/api/v1/options", { token });
    expect(listed.body.data?.options.find((o) => o.key === "ampAccessToken")).toEqual({
      key: "ampAccessToken",
      secret: true,
      value: null,
      set: false,
      env: null,
      field: null,
      core: {
        feature: "codeWorkers",
        label: "Amp access token",
        hint: "A personal access token from ampcode.com, Settings. It needs the scopes amp.api:threads:write, amp.api:threads.meta:read and amp.api:threads.contents:read.",
        placeholder: "sgamp_user_…",
      },
    });
    expect(statusOf("amp")).toEqual({
      state: "disabled",
      detail: "Add the Amp access token in Settings, Code.",
    });
  });

  it("saves the token sealed and turns the worker on without a restart", async () => {
    const amp = buildHarnesses().find((harness) => harness.id === "amp")!;
    const saved = await save("ampAccessToken", "tok-secret-1");
    expect(saved.status).toBe(200);
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:ampAccessToken")).get();
    expect(row?.value).not.toContain("tok-secret-1");
    expect(amp.status()).toEqual({ state: "connected" });
  });

  it("refuses a T3 Code server URL that is not a URL", async () => {
    const saved = await save("t3codeUrl", "my-server");
    expect(saved.status).toBe(400);
    expect(statusOf("t3code")?.state).toBe("disabled");
  });
});
