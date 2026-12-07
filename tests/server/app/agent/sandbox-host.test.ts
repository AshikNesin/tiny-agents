import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { definePlugin } from "../../../../packages/plugin/src/index";
import {
  sandboxConfigured,
  sandboxConnection,
  sandboxEditorTarget,
  sandboxPlaceId,
  sandboxPublicKey,
} from "../../../../apps/web/src/server/api/sandbox/sandbox-host";
import { pluginSandboxPlaces, type AppPlugin } from "../../../../apps/web/src/server/plugins";
import { appEnv } from "../../../../apps/web/src/server/env";
import { saveSandboxSetting } from "../../../../apps/web/src/server/api/sandbox/sandbox-settings";
import { db, kv } from "../../../../apps/web/src/server/db";

const placePlugin = (pluginId: string, placeId: string): AppPlugin =>
  definePlugin({
    id: pluginId,
    surface: {
      sandboxPlace: {
        id: placeId,
        label: placeId,
        inSettings: true,
        target: () => undefined,
        configured: () => false,
      },
    },
  });

describe("the sandbox runs where Settings says, through the plugin that offers it", () => {
  afterEach(() => {
    saveSandboxSetting("sandboxProvider", "");
    saveSandboxSetting("instaboxApiKey", "");
  });

  it("runs on your VM unless told otherwise", () => {
    expect(sandboxPlaceId(appEnv())).toBe("ssh");
    expect(sandboxPlaceId(appEnv({ SANDBOX_PROVIDER: "microvm" }))).toBe("microvm");
  });

  it("asks the chosen place, so Instabox needs no host and shows no SSH key", () => {
    saveSandboxSetting("sandboxProvider", "instabox");
    saveSandboxSetting("instaboxApiKey", "ibk_test");
    const env = appEnv({ NODE_ENV: "production", SANDBOX_HOST: "vm" });
    expect(sandboxConfigured(env)).toBe(true);
    expect(sandboxPublicKey(env)).toBeNull();
    expect(sandboxEditorTarget(env)).toBeNull();
    expect(sandboxConnection(env)?.host).toBe("instabox:tiny-agents");
  });

  it("offers only the places a plugin lists for Settings", () => {
    expect(() => saveSandboxSetting("sandboxProvider", "microvm")).toThrow(
      '"microvm" is not a place the sandbox runs here: ssh or instabox.',
    );
  });

  it("names a place no plugin offers on first use, instead of failing to start", async () => {
    db.insert(kv)
      .values({ key: "OPTION:sandboxProvider", value: JSON.stringify("gone"), expiresAt: null })
      .run();
    try {
      const connection = sandboxConnection(appEnv());
      await expect(connection!.exec("true")).rejects.toThrow(
        'The sandbox runs on "gone", which no plugin here offers. Choose where it runs in Settings → Features → Sandbox.',
      );
      connection!.close();
    } finally {
      db.delete(kv).where(eq(kv.key, "OPTION:sandboxProvider")).run();
    }
  });

  it("refuses two plugins that offer the same place", () => {
    expect(() =>
      pluginSandboxPlaces([placePlugin("one", "box"), placePlugin("two", "box")]),
    ).toThrow('Two plugins offer the sandbox place "box".');
    expect(pluginSandboxPlaces([placePlugin("one", "box")]).map((place) => place.id)).toEqual([
      "box",
    ]);
  });
});
