import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { eq, like } from "drizzle-orm";
import { db, kv } from "../../../apps/web/src/server/db";
import { option, resealOptions } from "../../../apps/web/src/server/api/options/options";
import { placeSettingDefs } from "../../../apps/web/src/server/api/options/place-settings";
import {
  browserLiveViewHint,
  setBrowserSessionsForTests,
} from "../../../apps/web/src/server/api/bots/browser.sessions";
import { setComputerSessionsForTests } from "../../../apps/web/src/server/api/bots/computer.sessions";
import type { BrowserSessions } from "../../../packages/sandbox/src/browser-sessions";
import type { ComputerSessions } from "../../../packages/sandbox/src/computer-sessions";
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
      core: {
        feature: "webSearch",
        label: "TinyFish API key",
        hint: "Turns on web search and web page reading for bots.",
        placeholder: null,
      },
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
    expect(resealOptions(placeSettingDefs())).toEqual({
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
    expect(() => resealOptions(placeSettingDefs())).toThrow(
      expect.objectContaining({ reason: "weak_key" }),
    );
    vi.unstubAllEnvs();
    expect(option("tinyfishApiKey")).toBe("tf-key");
  });

  it("list each core setting with the card, label and placeholder Settings draws", async () => {
    const list = await api<OptionsData>(app, "/api/v1/options", { token });
    expect(find(list.body.data, "computerDesktopSize")?.core).toEqual({
      feature: "computer",
      label: "Desktop size",
      hint: "The size of the bots' desktop, WIDTHxHEIGHT.",
      placeholder: "1280x800",
    });
    expect(find(list.body.data, "timeZone")?.core?.feature).toBe("clock");
    expect(find(list.body.data, "pushoverUserKey")?.core?.feature).toBe("notifications");
    expect(find(list.body.data, "browserProvider")?.core).toBeNull();
  });

  it("restart only what a saved core setting declares", async () => {
    const closed: string[] = [];
    const watch = () => {
      setBrowserSessionsForTests({
        closeAll: async () => void closed.push("browser"),
      } as unknown as BrowserSessions);
      setComputerSessionsForTests({
        closeAll: async () => void closed.push("computer"),
      } as unknown as ComputerSessions);
    };
    try {
      watch();
      expect((await save("computerDesktopSize", "1440x900")).status).toBe(200);
      expect(closed).toEqual(["computer"]);
      closed.length = 0;
      watch();
      expect((await save("browserLocale", "de-DE")).status).toBe(200);
      expect(closed).toEqual(["browser"]);
      closed.length = 0;
      watch();
      expect((await save("timeZone", "Europe/Berlin")).status).toBe(200);
      expect(closed).toEqual([]);
    } finally {
      setBrowserSessionsForTests(undefined);
      setComputerSessionsForTests(undefined);
    }
  });

  it("answer 404 for a name that is not a setting", async () => {
    expect((await save("nope", "x")).status).toBe(404);
  });
});

describe("where the browser runs, in Settings", () => {
  const cdpHint =
    "The browser runs at a CDP URL, which has no live view here. Open its service's own page to watch it.";

  it("saves the CDP place and its URL, and the browser then runs there", async () => {
    vi.stubEnv("BROWSER_EXECUTABLE_PATH", "");
    vi.stubEnv("BROWSER_CDP_URL", "");
    vi.stubEnv("BROWSER_PROVIDER", "");
    expect((await save("browserProvider", "cdp")).status).toBe(200);
    const res = await save("browserCdpUrl", "wss://browser.example/devtools/browser/abc");
    expect(res.status).toBe(200);
    expect(find(res.body.data, "browserCdpUrl")).toEqual({
      key: "browserCdpUrl",
      secret: false,
      value: "wss://browser.example/devtools/browser/abc",
      set: true,
      env: null,
      field: {
        socket: "browser",
        place: "cdp",
        label: "CDP URL",
        hint: "The browser's DevTools WebSocket (ws:// or wss://) or HTTP endpoint.",
        placeholder: "wss://browser.example/devtools/browser/…",
      },
      core: null,
    });
    expect(browserLiveViewHint()).toBe(cdpHint);
  });

  it("keeps the CDP token sealed and never sends it back", async () => {
    const res = await save("browserCdpToken", "cdp-secret-1");
    expect(find(res.body.data, "browserCdpToken")).toMatchObject({
      secret: true,
      value: null,
      set: true,
    });
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:browserCdpToken")).get();
    expect(row?.value).not.toContain("cdp-secret-1");
  });

  it("refuses a place no plugin offers, and a CDP URL that is not one", async () => {
    const place = await save("browserProvider", "upsy");
    expect(place.status).toBe(400);
    expect(JSON.stringify(place.body)).toContain(
      '\\"upsy\\" is not a place the browser runs here: local or cdp or sandbox.',
    );
    const url = await save("browserCdpUrl", "ftp://browser.example");
    expect(url.status).toBe(400);
    expect(JSON.stringify(url.body)).toContain(
      "A CDP URL starts with ws://, wss://, http:// or https://.",
    );
  });

  it("lists the browser places for the Settings card", async () => {
    const res = await api<FeaturesData>(app, "/api/v1/features", { token });
    expect(res.body.data!.browserPlaces.map((place) => [place.id, place.label])).toEqual([
      ["local", "This server"],
      ["cdp", "A CDP URL"],
      ["sandbox", "The sandbox"],
    ]);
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
