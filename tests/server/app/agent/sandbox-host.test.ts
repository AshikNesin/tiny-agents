import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { definePlugin } from "../../../../packages/plugin/src/index";
import {
  misconfiguredMachine,
  settingsPlace,
  type SandboxPlace,
} from "../../../../packages/sandbox/src/index";
import {
  sandboxConfigured,
  sandboxConnection,
  sandboxSetupHint,
  prepareSandboxPlaces,
  sandboxPlaceId,
} from "../../../../apps/web/src/server/api/sandbox/sandbox-host";
import type { AppPlugin } from "../../../../apps/web/src/server/plugins";
import { SandboxPlaces } from "../../../../apps/web/src/server/api/sandbox/sandbox-place";
import { sandboxPlaces } from "../../../../apps/web/src/server/api/sandbox/sandbox-places";
import { appEnv } from "../../../../apps/web/src/server/env";
import {
  savePlaceSetting,
  checkPlaceSettings,
} from "../../../../apps/web/src/server/api/options/place-settings";
import { db, kv } from "../../../../apps/web/src/server/db";

const placePlugin = (pluginId: string, placeId: string): AppPlugin =>
  definePlugin({
    id: pluginId,
    give: [
      SandboxPlaces.give({
        id: placeId,
        label: placeId,
        inSettings: true,
        target: () => undefined,
        setupHint: () => `Set up ${placeId}.`,
      }),
    ],
  });

const boxPlace: SandboxPlace<"boxToken"> = {
  id: "box",
  label: "Box",
  inSettings: true,
  options: { boxToken: { label: "Box token", hint: "A token for the box." } },
  target({ setting }) {
    const token = setting("boxToken") ?? "none";
    return {
      key: token,
      machine: misconfiguredMachine(`box:${token}`, new Error("offline")),
    };
  },
  setupHint: () => undefined,
};

describe("the sandbox runs where Settings says, through the plugin that offers it", () => {
  afterEach(() => {
    db.delete(kv).where(eq(kv.key, "OPTION:sandboxProvider")).run();
    db.delete(kv).where(eq(kv.key, "OPTION:boxToken")).run();
  });

  it("runs on your VM unless told otherwise", () => {
    expect(sandboxPlaceId(appEnv())).toBe("ssh");
    expect(sandboxPlaceId(appEnv({ SANDBOX_PROVIDER: "microvm" }))).toBe("microvm");
  });

  it("asks the chosen place for its machine, and the place reads its own settings", () => {
    db.insert(kv)
      .values([
        { key: "OPTION:sandboxProvider", value: JSON.stringify("box"), expiresAt: null },
        { key: "OPTION:boxToken", value: JSON.stringify("t1"), expiresAt: null },
      ])
      .run();
    const env = appEnv({ NODE_ENV: "production" });
    expect(sandboxConfigured(env, [boxPlace])).toBe(true);
    const connection = sandboxConnection(env, [boxPlace]);
    expect(connection?.host).toBe("box:t1");
    connection?.close();
  });

  it("offers only the places a plugin lists for Settings, whichever plugins are installed", () => {
    expect(() => savePlaceSetting("sandboxProvider", "microvm")).toThrow(
      '"microvm" is not a place the sandbox runs here: ssh',
    );
  });

  it("names a place no plugin offers on first use, instead of failing to start", async () => {
    db.insert(kv)
      .values({
        key: "OPTION:sandboxProvider",
        value: JSON.stringify("gone"),
        expiresAt: null,
      })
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
    expect(() => sandboxPlaces([placePlugin("one", "box"), placePlugin("two", "box")])).toThrow(
      'Two plugins offer the sandbox place "box".',
    );
    expect(sandboxPlaces([placePlugin("one", "box")]).map((place) => place.id)).toEqual(["box"]);
  });

  it("prepares only the chosen place at boot", () => {
    const prepared: string[] = [];
    const preparing = (id: string): SandboxPlace => ({
      id,
      label: id,
      inSettings: true,
      target: () => undefined,
      setupHint: () => undefined,
      prepare: () => void prepared.push(id),
    });
    prepareSandboxPlaces(appEnv({ SANDBOX_PROVIDER: "microvm" }), [
      preparing("ssh"),
      preparing("microvm"),
    ]);
    expect(prepared).toEqual(["microvm"]);
  });

  it("refuses a place setting the core or another place already has, before Settings loads", () => {
    const named = (id: string, key: string): SandboxPlace => ({
      id,
      label: id,
      inSettings: true,
      options: { [key]: { label: key, hint: key } },
      target: () => undefined,
      setupHint: () => undefined,
    });
    expect(() => prepareSandboxPlaces(appEnv(), [named("box", "timeZone")])).toThrow(
      "The sandbox place box declares the setting timeZone, which the core already has. Give it another name.",
    );
    expect(() =>
      checkPlaceSettings({ sandbox: [named("box", "boxKey"), named("crate", "boxKey")] }),
    ).toThrow(
      "The sandbox place crate declares the setting boxKey, which box already has. Give it another name.",
    );
  });

  it("refuses a sandbox place setting that a browser place already has, at boot", () => {
    const declaring: SandboxPlace = {
      id: "box",
      label: "Box",
      inSettings: true,
      options: { browserCdpUrl: { label: "URL", hint: "" } },
      target: () => undefined,
      setupHint: () => undefined,
    };
    expect(() => prepareSandboxPlaces(appEnv(), [declaring])).toThrow(
      "The browser place cdp declares the setting browserCdpUrl, which a sandbox place already has. Give it another name.",
    );
  });
});

const cratePlace: SandboxPlace<"crateKey" | "crateName"> = settingsPlace({
  id: "crate",
  label: "Crate",
  inSettings: true,
  options: {
    crateKey: { label: "Crate key", hint: "A key for the crate." },
    crateName: { label: "Crate name", hint: "The crate bots use." },
  },
  settings({ setting }) {
    const key = setting("crateKey");
    if (!key) throw new Error("The sandbox runs on Crate but has no key.");
    return { key, name: setting("crateName") ?? "bots" };
  },
  machine: (settings) => misconfiguredMachine(`crate:${settings.name}`, new Error("offline")),
});

describe("a place that states its settings", () => {
  afterEach(() => {
    for (const key of ["sandboxProvider", "crateKey", "crateName"]) {
      db.delete(kv)
        .where(eq(kv.key, `OPTION:${key}`))
        .run();
    }
  });

  const save = (key: string, value: string) =>
    db
      .insert(kv)
      .values({ key: `OPTION:${key}`, value: JSON.stringify(value), expiresAt: null })
      .onConflictDoUpdate({ target: kv.key, set: { value: JSON.stringify(value) } })
      .run();

  it("is not configured while a setting it needs is unset, and names it on first use", async () => {
    save("sandboxProvider", "crate");
    const env = appEnv({ NODE_ENV: "production" });
    expect(sandboxConfigured(env, [cratePlace])).toBe(false);
    expect(sandboxSetupHint(env, [cratePlace])).toBe("The sandbox runs on Crate but has no key.");
    const connection = sandboxConnection(env, [cratePlace]);
    expect(connection?.host).toBe("crate");
    await expect(connection!.exec("true")).rejects.toThrow(
      "The sandbox runs on Crate but has no key.",
    );
    connection!.close();
  });

  it("is configured once the setting is saved, and opens a new connection when one changes", () => {
    save("sandboxProvider", "crate");
    save("crateKey", "k1");
    const env = appEnv({ NODE_ENV: "production" });
    expect(sandboxConfigured(env, [cratePlace])).toBe(true);
    const first = sandboxConnection(env, [cratePlace]);
    expect(first?.host).toBe("crate:bots");
    expect(sandboxConnection(env, [cratePlace])).toBe(first);
    save("crateName", "builds");
    const second = sandboxConnection(env, [cratePlace]);
    expect(second?.host).toBe("crate:builds");
    expect(second).not.toBe(first);
    first?.close();
    second?.close();
  });
});
