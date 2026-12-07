import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { eq, like } from "drizzle-orm";
import { db, kv } from "../../../apps/web/src/server/db";
import { option, resealOptions } from "../../../apps/web/src/server/api/options/options";
import { sandboxSettingDefs } from "../../../apps/web/src/server/api/sandbox/sandbox-settings";
import type {
  FeaturesData,
  OptionsData,
  OptionView,
} from "../../../apps/web/src/shared/api/options";
import { api, createTestApp } from "../helpers";
import { authToken } from "../fixtures";

const app = createTestApp();
let token: string;

beforeAll(async () => {
  token = await authToken("options-test@example.com");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  db.delete(kv).where(like(kv.key, "OPTION:%")).run();
});

const save = (key: string, value: string) =>
  api<OptionsData>(app, `/api/v1/options/${key}`, { method: "PUT", token, json: { value } });

const find = (data: OptionsData | undefined, key: string): OptionView | undefined =>
  data?.options.find((o) => o.key === key);

describe("options routes", () => {
  it("require a session", async () => {
    expect((await api(app, "/api/v1/options")).status).toBe(401);
  });

  it("save a key sealed, never send it back, and hand it to the server", async () => {
    const res = await save("tinyfishApiKey", "  tf-key-123  ");
    expect(res.status).toBe(200);
    expect(find(res.body.data, "tinyfishApiKey")).toEqual({
      key: "tinyfishApiKey",
      secret: true,
      value: null,
      set: true,
      env: null,
      field: null,
    });
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:tinyfishApiKey")).get();
    expect(row?.value).not.toContain("tf-key-123");
    expect(option("tinyfishApiKey")).toBe("tf-key-123");
  });

  it("show a plain value and clear it when saved empty", async () => {
    expect(find((await save("browserLocale", "de-DE")).body.data, "browserLocale")?.value).toBe(
      "de-DE",
    );
    const cleared = await save("browserLocale", "");
    expect(find(cleared.body.data, "browserLocale")).toMatchObject({ value: null, set: false });
    expect(option("browserLocale")).toBeUndefined();
  });

  it("refuse a value that does not parse", async () => {
    const res = await save("computerDesktopSize", "huge");
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("WIDTHxHEIGHT");
    expect((await save("timeZone", "Mars/Olympus")).status).toBe(400);
  });

  it("let an env variable win, and refuse to change it here", async () => {
    vi.stubEnv("BROWSER_ALLOWED_PRIVATE_HOSTS", "router.lan");
    const list = await api<OptionsData>(app, "/api/v1/options", { token });
    expect(find(list.body.data, "browserAllowedPrivateHosts")).toMatchObject({
      value: "router.lan",
      env: "BROWSER_ALLOWED_PRIVATE_HOSTS",
    });
    expect((await save("browserAllowedPrivateHosts", "nas.lan")).status).toBe(409);
    vi.unstubAllEnvs();
  });

  it("turn Pushover on with the keys saved here", async () => {
    vi.stubEnv("PUSHOVER_API_TOKEN", "");
    vi.stubEnv("PUSHOVER_USER_KEY", "");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ status: 1, devices: ["phone"] }),
    );
    expect((await save("pushoverApiToken", "a".repeat(30))).status).toBe(200);
    expect((await save("pushoverUserKey", "u".repeat(30))).status).toBe(200);
    const status = await api<{ state: string }>(app, "/api/v1/notifications/status", { token });
    expect(status.body.data?.state).toBe("connected");
    expect((await save("pushoverUserKey", "")).status).toBe(200);
    const cleared = await api<Record<string, unknown>>(app, "/api/v1/notifications/status", {
      token,
    });
    expect(cleared.body.data).toMatchObject({ state: "not_configured", devices: [] });
    expect(cleared.body.data).not.toHaveProperty("checkedAt");
  });

  it("answer 400, naming SECRETS_KEY, when a key cannot be sealed", async () => {
    vi.stubEnv("SECRETS_KEY", "");
    const res = await save("tinyfishApiKey", "tf-key");
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain("SECRETS_KEY");
    vi.unstubAllEnvs();
  });

  it("re-seal saved keys under a new SECRETS_KEY and name the ones it can't read", async () => {
    const oldKey = process.env.SECRETS_KEY!;
    await save("tinyfishApiKey", "tf-key");
    vi.stubEnv("SECRETS_KEY", "Xfrp6IDmk82w_uq-1-nk63YauElKDQ8D3G8h6lzhTZw-");
    await save("pushoverUserKey", "lost-user-key");
    vi.stubEnv("SECRETS_KEY", "k4VectorLongKey3W9tZQbGe7Yd2Rm5Tu8Hi1OxPv6Cj4Nf");
    vi.stubEnv("SECRETS_KEY_PREVIOUS", oldKey);
    expect(resealOptions(sandboxSettingDefs())).toEqual({
      resealed: 1,
      skipped: ["pushoverUserKey"],
    });
    vi.stubEnv("SECRETS_KEY_PREVIOUS", "");
    expect(option("tinyfishApiKey")).toBe("tf-key");
    vi.unstubAllEnvs();
  });

  it("stop the re-seal when the new SECRETS_KEY is too weak", async () => {
    const oldKey = process.env.SECRETS_KEY!;
    await save("tinyfishApiKey", "tf-key");
    vi.stubEnv("SECRETS_KEY", "short");
    vi.stubEnv("SECRETS_KEY_PREVIOUS", oldKey);
    expect(() => resealOptions(sandboxSettingDefs())).toThrow(
      expect.objectContaining({ reason: "weak_key" }),
    );
    vi.unstubAllEnvs();
    expect(option("tinyfishApiKey")).toBe("tf-key");
  });

  it("answer 404 for a name that is not a setting", async () => {
    expect((await save("nope", "x")).status).toBe(404);
  });
});

describe("GET /features", () => {
  it("lists the plugins this server runs, with claude-code only when PLUGINS names it", async () => {
    const off = await api<FeaturesData>(app, "/api/v1/features", { token });
    expect(off.status).toBe(200);
    expect(off.body.data!.plugins).toContain("memory");
    expect(off.body.data!.plugins).not.toContain("claude-code");

    vi.stubEnv("PLUGINS", "claude-code");
    const on = await api<FeaturesData>(app, "/api/v1/features", { token });
    expect(on.body.data!.plugins).toContain("claude-code");
  });
});
