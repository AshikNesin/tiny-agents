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
      detail: "Add the Amp access token in Settings, Projects, Outside workers.",
    });
  });

  it("saves the token sealed, checks it with Amp, and turns the worker on without a restart", async () => {
    const sent: { url: string; auth: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
      return Response.json({ error: "Thread not found" }, { status: 404 });
    });
    const amp = buildHarnesses().find((harness) => harness.id === "amp")!;
    const saved = await save("ampAccessToken", "tok-secret-1");
    expect(saved.status).toBe(200);
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:ampAccessToken")).get();
    expect(row?.value).not.toContain("tok-secret-1");
    expect(amp.status()).toEqual({ state: "connecting" });
    expect(await amp.remote?.check()).toEqual({ state: "connected" });
    expect(sent).toContainEqual({
      url: "https://ampcode.com/api/v2/threads/T-00000000-0000-0000-0000-000000000000/metadata",
      auth: "Bearer tok-secret-1",
    });
  });

  it("shows Amp's refusal of a bad token as the worker's status", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "Invalid access token" }, { status: 401 }),
    );
    const amp = buildHarnesses().find((harness) => harness.id === "amp")!;
    await save("ampAccessToken", "tok-wrong");
    expect(await amp.remote?.check()).toEqual({
      state: "disabled",
      detail:
        "Amp refused the access token: Invalid access token. Make a new one with the scopes amp.api:threads:write, amp.api:threads.meta:read, amp.api:threads.contents:read.",
    });
  });

  it("refuses a T3 Code server URL that is not a URL", async () => {
    const saved = await save("t3codeUrl", "my-server");
    expect(saved.status).toBe(400);
    expect(statusOf("t3code")?.state).toBe("disabled");
  });
});
