import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createPluginBuilderToolkit } from "../../../packages/agent/src/toolkits/plugin-builder";
import { defaultPermission } from "../../../packages/agent/src/wire";
import { pluginBuilderStore } from "../../../apps/web/src/core-plugins/plugin-builder/server/plugin-builder.store";
import { NODE_PORTS } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.load";
import { installAppForTests } from "../../../apps/web/src/server/app-root";
import { db, kv } from "../../../apps/web/src/server/db";
import type { OwnerPlugins } from "../../../apps/web/src/shared/api/owner-plugins";
import { api, createTestApp, type TestApp } from "../helpers";
import { authToken, closeAppRuntime, openAppRuntime, resetAppTables } from "../fixtures";

const ownerToken = await authToken("plugin-undo-owner@example.com", 993_402);

const says = (message: string) => `export default {
  fetch(): Response {
    return Response.json({ message: "${message}" });
  },
};
`;

describe("undoing a change to a plugin", () => {
  let app: TestApp;
  let dir: string;

  const list = async () =>
    (await api<OwnerPlugins>(app, "/api/v1/owner-plugins", { token: ownerToken })).body.data!;
  const greeting = async () => {
    const response = await app.request("/api/v1/p/greeter/", {
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    return ((await response.json()) as { message: string }).message;
  };
  const write = (message: string) =>
    pluginBuilderStore.write("greeter", {
      files: [{ path: "plugin.ts", text: says(message) }],
      remove: [],
    });
  const onDisk = () => readFileSync(path.join(dir, "greeter", "plugin.ts"), "utf8");

  beforeEach(async () => {
    await openAppRuntime();
    await resetAppTables();
    db.delete(kv).where(like(kv.key, "OWNER_PLUGIN%")).run();
    dir = mkdtempSync(path.join(tmpdir(), "plugin-undo-test-"));
    installAppForTests({
      ownerPluginHost: { dir, ports: NODE_PORTS },
      ownerPlugins: new Map(),
      builtInReplacements: new Map(),
    });
    app = createTestApp();
  });

  afterEach(async () => {
    rmSync(dir, { recursive: true, force: true });
    await closeAppRuntime();
  });

  it("asks the owner before a bot undoes a change", () => {
    const undo = createPluginBuilderToolkit(pluginBuilderStore).tools.find(
      (tool) => tool.name === "undo_plugin",
    );
    expect(defaultPermission(undo!)).toBe("ask");
  });

  it("goes back one version at a time, and each one runs at once", async () => {
    await write("one");
    await write("two");
    await write("three");

    expect(await pluginBuilderStore.undo("greeter")).toEqual({
      status: "undone",
      back: "earlier",
      error: null,
    });
    expect(onDisk()).toBe(says("two"));
    expect(await greeting()).toBe("two");

    await pluginBuilderStore.undo("greeter");
    expect(onDisk()).toBe(says("one"));
    expect(await greeting()).toBe("one");

    expect(await pluginBuilderStore.undo("greeter")).toEqual({
      status: "refused",
      reason: 'The plugin "greeter" has no earlier version to go back to.',
    });
    expect(await greeting()).toBe("one");
  });

  it("discards a change that failed to load before it goes back further", async () => {
    await write("one");
    await write("two");
    await pluginBuilderStore.write("greeter", {
      files: [{ path: "plugin.ts", text: "export default {};\n" }],
      remove: [],
    });
    expect((await list()).plugins[0]).toMatchObject({ status: "changed", undoable: true });

    expect(await pluginBuilderStore.undo("greeter")).toEqual({
      status: "undone",
      back: "running",
      error: null,
    });
    expect(onDisk()).toBe(says("two"));
    expect((await list()).plugins[0]).toMatchObject({ status: "running", undoable: true });

    expect(await pluginBuilderStore.undo("greeter")).toMatchObject({ back: "earlier" });
    expect(await greeting()).toBe("one");
  });

  it("takes away a file the undone change added", async () => {
    await write("one");
    await pluginBuilderStore.write("greeter", {
      files: [{ path: "lib/extra.ts", text: "export const extra = 1;\n" }],
      remove: [],
    });
    expect(existsSync(path.join(dir, "greeter", "lib", "extra.ts"))).toBe(true);

    await pluginBuilderStore.undo("greeter");
    expect(existsSync(path.join(dir, "greeter", "lib", "extra.ts"))).toBe(false);
    expect(await greeting()).toBe("one");
  });

  it("offers Undo to the owner only when there is something to undo", async () => {
    const undo = () =>
      api<OwnerPlugins>(app, "/api/v1/owner-plugins/greeter/undo", {
        method: "POST",
        token: ownerToken,
      });
    await write("one");
    expect((await list()).plugins[0]).toMatchObject({ id: "greeter", undoable: false });
    expect((await undo()).status).toBe(409);

    await write("two");
    expect((await list()).plugins[0]).toMatchObject({ undoable: true });
    const undone = await undo();
    expect(undone.status).toBe(200);
    expect(undone.body.data!.plugins[0]).toMatchObject({
      id: "greeter",
      status: "running",
      undoable: false,
      files: [{ path: "plugin.ts", text: says("one") }],
    });
  });

  it("also goes back from a change the owner made by hand and approved", async () => {
    await write("one");
    writeFileSync(path.join(dir, "greeter", "plugin.ts"), says("by hand"));
    const { hash } = (await list()).plugins[0]!;
    await api(app, "/api/v1/owner-plugins/greeter/approve", {
      method: "POST",
      token: ownerToken,
      json: { hash },
    });
    expect(await greeting()).toBe("by hand");

    await pluginBuilderStore.undo("greeter");
    expect(await greeting()).toBe("one");
  });

  it("brings a built-in back as shipped when its first change is undone", async () => {
    const shipped = readFileSync("apps/web/src/core-plugins/memory/web.tsx", "utf8");
    await pluginBuilderStore.write("memory", {
      files: [{ path: "web.tsx", text: shipped.replace('label: "Memory"', 'label: "Notes"') }],
      remove: [],
    });
    expect((await list()).plugins[0]).toMatchObject({ id: "memory", undoable: true });

    expect(await pluginBuilderStore.undo("memory")).toEqual({
      status: "undone",
      back: "shipped",
      error: null,
    });
    expect(existsSync(path.join(dir, "memory"))).toBe(false);
    expect((await list()).plugins).toEqual([]);
    const memory = (await pluginBuilderStore.list()).find((plugin) => plugin.id === "memory");
    expect(memory?.state).toBe("built in; running as shipped");
  });

  it("keeps the last ten versions and no more", async () => {
    for (let version = 0; version <= 11; version++) await write(`v${version}`);
    for (let step = 0; step < 10; step++) await pluginBuilderStore.undo("greeter");
    expect(await greeting()).toBe("v1");
    expect(await pluginBuilderStore.undo("greeter")).toMatchObject({ status: "refused" });
  });

  it("forgets a plugin's versions when the plugin is deleted", async () => {
    await write("one");
    await write("two");
    await pluginBuilderStore.delete("greeter");
    await write("three");
    expect(await pluginBuilderStore.undo("greeter")).toMatchObject({ status: "refused" });
    expect(await greeting()).toBe("three");
  });
});
