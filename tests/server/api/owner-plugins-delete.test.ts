import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, like, or } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import {
  createPluginBuilderToolkit,
  renderOwnedPlugins,
} from "../../../packages/agent/src/toolkits/plugin-builder";
import { effectivePermission } from "../../../packages/agent/src/capabilities";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../packages/agent/src/testing";
import { pluginBuilderStore } from "../../../apps/web/src/core-plugins/plugin-builder/server/plugin-builder.store";
import { ownerPluginStore } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.data";
import {
  NODE_PORTS,
  type OwnerPluginPorts,
} from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.load";
import {
  ownerToolPermissions,
  setOwnerToolPermissions,
} from "../../../apps/web/src/server/api/bots/tool-permissions";
import { app as appRoot, installAppForTests } from "../../../apps/web/src/server/app-root";
import { bots, db, guests, kv } from "../../../apps/web/src/server/db";
import type { OwnerPlugins } from "../../../apps/web/src/shared/api/owner-plugins";
import { api, createTestApp, type TestApp } from "../helpers";
import { authToken, closeAppRuntime, openAppRuntime, resetAppTables, seedBot } from "../fixtures";
import { until } from "../fixtures/until";

const GUEST_ID = 993_702;
const ownerToken = await authToken("plugin-delete-owner@example.com", 993_701);
const guestToken = await authToken("plugin-delete-guest@example.com", GUEST_ID);

const GREETER = `export default {
  fetch(): Response {
    return Response.json({ message: "hello" });
  },
  tools: [{ name: "wave", description: "Wave at someone.", run: () => "waved" }],
  every: { minutes: 5, run() {} },
};
`;

describe("deleting an owner plugin", () => {
  let app: TestApp;
  let dir: string;
  let elsewhere: string;
  let stopTimer: () => void;
  let stopped: number;
  let beforeImport: () => Promise<void>;

  const ports: OwnerPluginPorts = {
    ...NODE_PORTS,
    every: () => () => stopTimer(),
    importModule: async (file) => {
      await beforeImport();
      return NODE_PORTS.importModule(file);
    },
  };

  function write(id: string, text = GREETER): void {
    mkdirSync(path.join(dir, id), { recursive: true });
    writeFileSync(path.join(dir, id, "plugin.ts"), text);
  }

  const list = async () =>
    (await api<OwnerPlugins>(app, "/api/v1/owner-plugins", { token: ownerToken })).body.data!;

  const ids = async () => (await list()).plugins.map((plugin) => plugin.id);

  const switchOn = async (id: string) => {
    const { hash } = (await list()).plugins.find((plugin) => plugin.id === id)!;
    const { status } = await api(app, `/api/v1/owner-plugins/${id}/approve`, {
      method: "POST",
      json: { hash },
      token: ownerToken,
    });
    expect(status).toBe(200);
  };

  const remove = (id: string, token = ownerToken) =>
    api<OwnerPlugins>(app, `/api/v1/owner-plugins/${encodeURIComponent(id)}`, {
      method: "DELETE",
      token,
    });

  const callStatus = async (id: string) =>
    (await app.request(`/api/v1/p/${id}/`, { headers: { authorization: `Bearer ${ownerToken}` } }))
      .status;

  const pluginTools = () =>
    (appRoot().runtime!.capabilityInfo("plugin-tools")?.tools ?? []).map((tool) => tool.name);

  beforeEach(async () => {
    await openAppRuntime();
    await resetAppTables();
    db.delete(kv)
      .where(or(like(kv.key, "OWNER_PLUGIN:%"), like(kv.key, "PLUGIN_DATA:%")))
      .run();
    await setOwnerToolPermissions({});
    dir = mkdtempSync(path.join(tmpdir(), "plugin-delete-test-"));
    elsewhere = mkdtempSync(path.join(tmpdir(), "plugin-delete-elsewhere-"));
    writeFileSync(path.join(elsewhere, "plugin.ts"), GREETER);
    stopped = 0;
    stopTimer = () => {
      stopped += 1;
    };
    beforeImport = async () => {};
    installAppForTests({
      ownerPluginHost: { dir, ports },
      ownerPlugins: new Map(),
      builtInReplacements: new Map(),
    });
    app = createTestApp();
  });

  afterEach(async () => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
    await closeAppRuntime();
  });

  it("stops a running plugin and removes its folder, routes and tools, and no other plugin's", async () => {
    write("greeter");
    write("greeter-two");
    await switchOn("greeter");
    await switchOn("greeter-two");
    expect(pluginTools()).toEqual(["greeter_wave", "greeter_two_wave"]);

    const deleted = await remove("greeter");

    expect(deleted.status).toBe(200);
    expect(deleted.body.data!.plugins.map((plugin) => plugin.id)).toEqual(["greeter-two"]);
    expect(stopped).toBe(1);
    expect(readdirSync(dir)).toEqual(["greeter-two"]);
    expect(await callStatus("greeter")).toBe(404);
    expect(await callStatus("greeter-two")).toBe(200);
    expect(pluginTools()).toEqual(["greeter_two_wave"]);
  });

  it("deletes a plugin that is switched off, with files the app does not list", async () => {
    write("greeter");
    mkdirSync(path.join(dir, "greeter", "node_modules", "x"), { recursive: true });
    writeFileSync(path.join(dir, "greeter", ".hidden"), "x");
    expect((await remove("greeter")).status).toBe(200);
    expect(readdirSync(dir)).toEqual([]);
    expect(await ids()).toEqual([]);
  });

  it("lets a bot delete one, after which read_plugin no longer knows it", async () => {
    write("greeter");
    await switchOn("greeter");
    const replies = [
      {
        ...fauxAssistantMessage([fauxToolCall("delete_plugin", { name: "greeter" })]),
        stopReason: "toolUse" as const,
      },
      fauxAssistantMessage([fauxText("Done.")]),
    ];
    const runtime = await openTestRuntime({
      storePath: ":memory:",
      extensions: [createPluginBuilderToolkit(pluginBuilderStore).extension],
      respondWith: () => (replies.length > 1 ? replies.shift()! : replies[0]!),
    });
    const ref = await runtime.createConversation({ modelId: TEST_MODEL, systemPrompt: "" });
    await runtime.submit(ref, { requestId: "r1", text: "Delete the greeter plugin." });
    const call = await until(async () => {
      const state = await runtime.readChat(ref);
      const done = !state.busy && state.messages.some((message) => message.text === "Done.");
      return done && state.messages.flatMap((message) => message.toolCalls ?? [])[0];
    }, "the tool call to finish");
    await runtime.close();

    expect(call).toMatchObject({
      name: "delete_plugin",
      status: "done",
      output: 'The plugin "greeter" is deleted, with its files and everything it saved.',
    });
    expect(existsSync(path.join(dir, "greeter"))).toBe(false);
    expect(await callStatus("greeter")).toBe(404);
    expect(renderOwnedPlugins(await pluginBuilderStore.list(), "greeter")).toBe(
      'No plugin is called "greeter". Write its files with write_plugin to create it.',
    );
  });

  it("asks before every delete a bot makes, even when the owner chose always allow", () => {
    const tool = createPluginBuilderToolkit(pluginBuilderStore).tools.find(
      ({ name }) => name === "delete_plugin",
    )!;
    expect(effectivePermission(tool, { delete_plugin: "allow" })).toBe("ask");
  });

  it("refuses a built-in plugin, also one the owner changed", async () => {
    mkdirSync(path.join(dir, "memory"));
    writeFileSync(path.join(dir, "memory", "notes.md"), "mine");
    const reason =
      '"memory" is built in, so it cannot be deleted. Switch off the owner\'s changes to it to bring the shipped version back.';

    const refused = await remove("memory");
    expect(refused.status).toBe(403);
    expect(refused.body.error!.message).toBe(reason);
    expect(await pluginBuilderStore.delete("memory")).toEqual({ status: "refused", reason });
    expect((await remove("tasks")).status).toBe(403);
    expect(readFileSync(path.join(dir, "memory", "notes.md"), "utf8")).toBe("mine");
  });

  it("refuses a name no plugin has", async () => {
    const refused = await remove("nobody");
    expect(refused.status).toBe(404);
    expect(refused.body.error!.message).toBe('No plugin folder is called "nobody"');
  });

  it("refuses a name that leaves the plugins folder", async () => {
    write("greeter");
    const victim = path.basename(elsewhere);
    for (const id of [`../${victim}`, "..", ".", "greeter/..", elsewhere, "greeter/", ""]) {
      expect(await pluginBuilderStore.delete(id)).toEqual({
        status: "refused",
        reason: "A plugin's name is lowercase letters, digits and dashes, starting with a letter.",
      });
    }
    expect((await remove(`../${victim}`)).status).toBe(400);
    expect(readdirSync(elsewhere)).toEqual(["plugin.ts"]);
    expect(readdirSync(dir)).toEqual(["greeter"]);
  });

  it("refuses a plugin folder that is a link, and leaves the link and its target alone", async () => {
    write("greeter");
    symlinkSync(elsewhere, path.join(dir, "outside"));
    symlinkSync(path.join(dir, "greeter"), path.join(dir, "beside"));
    for (const id of ["outside", "beside"]) {
      const refused = await remove(id);
      expect(refused.status).toBe(409);
      expect(refused.body.error!.message).toBe(
        `The folder of "${id}" is a symbolic link, so nothing was deleted. Remove the link by hand.`,
      );
    }
    expect(readdirSync(elsewhere)).toEqual(["plugin.ts"]);
    expect(readdirSync(dir)).toEqual(["beside", "greeter", "outside"]);
  });

  it("removes a link inside the folder without touching what it points to", async () => {
    write("greeter");
    symlinkSync(elsewhere, path.join(dir, "greeter", "lib"));
    expect((await remove("greeter")).status).toBe(200);
    expect(readdirSync(dir)).toEqual([]);
    expect(readdirSync(elsewhere)).toEqual(["plugin.ts"]);
  });

  it("deletes nothing when the plugin cannot be stopped, and says so", async () => {
    write("greeter");
    await switchOn("greeter");
    await ownerPluginStore("greeter").set("note", "kept");
    stopTimer = () => {
      throw new Error("the timer is stuck");
    };

    const refused = await remove("greeter");
    expect(refused.status).toBe(409);
    expect(refused.body.error!.message).toBe(
      'The plugin "greeter" could not be stopped, so nothing was deleted: the timer is stuck',
    );
    expect(readFileSync(path.join(dir, "greeter", "plugin.ts"), "utf8")).toBe(GREETER);
    expect((await list()).plugins[0]).toMatchObject({ id: "greeter", status: "running" });
    expect(await callStatus("greeter")).toBe(200);
    expect(await ownerPluginStore("greeter").get("note")).toBe("kept");
  });

  it.skipIf(process.getuid?.() === 0)(
    "leaves the plugin off and listed when its folder cannot be removed, so a second try works",
    async () => {
      write("greeter");
      await switchOn("greeter");
      const locked = path.join(dir, "greeter", "lib");
      mkdirSync(locked);
      writeFileSync(path.join(locked, "a.ts"), "export const a = 1;\n");
      chmodSync(locked, 0o500);

      const refused = await remove("greeter");
      expect(refused.status).toBe(409);
      expect(refused.body.error!.message).toMatch(
        /^The plugin "greeter" is switched off, but its folder could not be removed completely: /,
      );
      expect((await list()).plugins).toMatchObject([{ id: "greeter", status: "waiting" }]);
      expect(await callStatus("greeter")).toBe(404);

      chmodSync(locked, 0o700);
      expect((await remove("greeter")).status).toBe(200);
      expect(await ids()).toEqual([]);
    },
  );

  it("starts a new plugin with the same name from nothing: not approved, no data, no allowed tools", async () => {
    write("greeter");
    await switchOn("greeter");
    await ownerPluginStore("greeter").set("note", "old");
    await ownerPluginStore("greeter-two").set("note", "other");
    const bot = await seedBot({
      toolPermissions: JSON.stringify({
        greeter_wave: "allow",
        write_plugin: "allow",
        greeter_nod: "off",
      }),
    });
    await setOwnerToolPermissions({ greeter_wave: "allow", web_search: "allow" });

    await remove("greeter");
    write("greeter");

    expect((await list()).plugins).toMatchObject([
      { id: "greeter", status: "waiting", runningHash: null, approved: null },
    ]);
    expect(await callStatus("greeter")).toBe(404);
    expect(await ownerPluginStore("greeter").list()).toEqual([]);
    expect(await ownerPluginStore("greeter-two").get("note")).toBe("other");
    expect(await ownerToolPermissions()).toEqual({ web_search: "allow" });
    const [row] = await db.select().from(bots).where(eq(bots.id, bot.id));
    expect(JSON.parse(row!.toolPermissions)).toEqual({ write_plugin: "allow", greeter_nod: "off" });
  });

  it("keeps what the owner allowed for a tool that only shares the start of its name", async () => {
    write("greeter");
    write("greeter-two");
    await switchOn("greeter-two");
    await setOwnerToolPermissions({ greeter_two_wave: "allow", greeter_wave: "allow" });
    await remove("greeter");
    expect(await ownerToolPermissions()).toEqual({ greeter_two_wave: "allow" });
  });

  it.each(["switched on in Settings", "written by a bot"])(
    "does not bring back a plugin deleted while it was still loading, %s",
    async (how) => {
      let loading = () => {};
      const reached = new Promise<void>((resolve) => {
        loading = resolve;
      });
      let go = () => {};
      const held = new Promise<void>((resolve) => {
        go = resolve;
      });
      write("greeter");
      const { hash } = (await list()).plugins[0]!;
      beforeImport = () => {
        loading();
        return held;
      };
      const starting =
        how === "written by a bot"
          ? pluginBuilderStore.write("greeter", {
              files: [{ path: "plugin.ts", text: GREETER }],
              remove: [],
            })
          : api(app, "/api/v1/owner-plugins/greeter/approve", {
              method: "POST",
              json: { hash },
              token: ownerToken,
            });
      await reached;
      expect((await remove("greeter")).status).toBe(200);
      go();
      await starting;

      expect(await callStatus("greeter")).toBe(404);
      expect(pluginTools()).toEqual([]);
      expect(stopped).toBe(1);
      write("greeter");
      expect((await list()).plugins).toMatchObject([{ status: "waiting", runningHash: null }]);
    },
  );

  it("lets nobody but the owner delete one", async () => {
    write("greeter");
    await db.insert(guests).values({ userId: GUEST_ID });
    expect((await remove("greeter", guestToken)).status).toBe(403);
    const anonymous = await app.request("/api/v1/owner-plugins/greeter", { method: "DELETE" });
    expect(anonymous.status).toBe(401);
    expect(await ids()).toEqual(["greeter"]);
  });
});
