import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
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
  vi.unstubAllGlobals();
  db.delete(kv).where(like(kv.key, "OPTION:%")).run();
});

const save = (key: string, value: string) =>
  api<OptionsData>(app, `/api/v1/options/${key}`, { method: "PUT", token, json: { value } });

const statusOf = (id: string) =>
  buildHarnesses()
    .find((harness) => harness.id === id)
    ?.status();

describe("outside worker settings", () => {
  it("lists a worker's settings on the code workers card, and T3 Code is off until they are saved", async () => {
    const listed = await api<OptionsData>(app, "/api/v1/options", { token });
    expect(listed.body.data?.options.find((o) => o.key === "t3codeToken")).toEqual({
      key: "t3codeToken",
      secret: true,
      value: null,
      set: false,
      env: null,
      field: null,
      core: {
        feature: "codeWorkers",
        label: "T3 Code access token",
        hint: "Filled in by Sign in, which lasts 30 days. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine.",
        placeholder: null,
      },
    });
    expect(statusOf("t3code")).toEqual({
      state: "disabled",
      detail:
        "T3 Code needs the server URL and a token. Add them in Settings, Projects, Outside workers.",
    });
  });

  it("saves the token sealed, and turns the worker on without a restart", async () => {
    const t3code = buildHarnesses().find((harness) => harness.id === "t3code")!;
    expect((await save("t3codeUrl", "https://t3.example.com")).status).toBe(200);
    expect((await save("t3codeToken", "tok-secret-1")).status).toBe(200);
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:t3codeToken")).get();
    expect(row?.value).not.toContain("tok-secret-1");
    expect(t3code.status()).toEqual({ state: "connecting" });
  });

  it("no longer offers the removed Amp worker or its token", async () => {
    const listed = await api<OptionsData>(app, "/api/v1/options", { token });
    expect(listed.body.data?.options.map((o) => o.key)).not.toContain("ampAccessToken");
    expect(buildHarnesses().map((harness) => harness.id)).not.toContain("amp");
  });

  it("refuses a T3 Code server URL that is not a URL", async () => {
    const saved = await save("t3codeUrl", "my-server");
    expect(saved.status).toBe(400);
    expect(statusOf("t3code")?.state).toBe("disabled");
  });
});
