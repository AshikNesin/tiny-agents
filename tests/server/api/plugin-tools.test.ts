import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { createPluginToolsToolkit } from "../../../packages/agent/src/toolkits/plugin-tools";
import { defaultPermission } from "../../../packages/agent/src/wire";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  openTestRuntime,
  TEST_MODEL,
} from "../../../packages/agent/src/testing";
import { ownerPluginStore } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.data";
import { NODE_PORTS } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.load";
import { ownerPluginTools } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.service";
import { app as appRoot, installAppForTests } from "../../../apps/web/src/server/app-root";
import { db, kv } from "../../../apps/web/src/server/db";
import type { OwnerPlugins } from "../../../apps/web/src/shared/api/owner-plugins";
import { api, createTestApp, type TestApp } from "../helpers";
import { authToken, closeAppRuntime, openAppRuntime, resetAppTables } from "../fixtures";
import { until } from "../fixtures/until";

const ownerToken = await authToken("plugin-tools-owner@example.com", 993_501);

const NOTES = `const notes: string[] = [];

export default {
  tools: [
    {
      name: "add",
      description: "Add a note.",
      parameters: {
        type: "object",
        properties: { text: { type: "string" } },
        required: ["text"],
      },
      run({ text }: { text: string }) {
        if (text === "") throw new Error("A note needs text.");
        notes.push(text);
        return { count: notes.length, latest: text };
      },
    },
    { name: "count", description: "Count the notes.", run: async () => \`\${notes.length} notes\` },
  ],
};
`;

async function botCalls(name: string, args: Parameters<typeof fauxToolCall>[1]) {
  const replies = [
    { ...fauxAssistantMessage([fauxToolCall(name, args)]), stopReason: "toolUse" as const },
    fauxAssistantMessage([fauxText("Done.")]),
  ];
  const runtime = await openTestRuntime({
    storePath: ":memory:",
    extensions: [createPluginToolsToolkit(ownerPluginTools()).extension],
    respondWith: () => (replies.length > 1 ? replies.shift()! : replies[0]!),
  });
  const ref = await runtime.createConversation({ modelId: TEST_MODEL, systemPrompt: "" });
  await runtime.submit(ref, { requestId: "r1", text: "Use the plugin." });
  const call = await until(async () => {
    const state = await runtime.readChat(ref);
    const done = !state.busy && state.messages.some((message) => message.text === "Done.");
    return done && state.messages.flatMap((message) => message.toolCalls ?? [])[0];
  }, "the tool call to finish");
  await runtime.close();
  return call;
}

describe("tools a run-time plugin gives to bots", () => {
  let app: TestApp;
  let dir: string;

  function write(id: string, text: string): void {
    mkdirSync(path.join(dir, id), { recursive: true });
    writeFileSync(path.join(dir, id, "plugin.ts"), text);
  }

  const list = async () =>
    (await api<OwnerPlugins>(app, "/api/v1/owner-plugins", { token: ownerToken })).body.data!;

  const approve = async (id: string) =>
    (
      await api<OwnerPlugins>(app, `/api/v1/owner-plugins/${id}/approve`, {
        method: "POST",
        json: { hash: (await list()).plugins.find((plugin) => plugin.id === id)!.hash },
        token: ownerToken,
      })
    ).body.data!.plugins.find((plugin) => plugin.id === id)!;

  const offered = () =>
    (appRoot().runtime!.capabilityInfo("plugin-tools")?.tools ?? []).map((tool) => tool.name);

  beforeEach(async () => {
    await openAppRuntime();
    await resetAppTables();
    db.delete(kv).where(like(kv.key, "OWNER_PLUGIN:%")).run();
    dir = mkdtempSync(path.join(tmpdir(), "plugin-tools-test-"));
    installAppForTests({ ownerPluginHost: { dir, ports: NODE_PORTS }, ownerPlugins: new Map() });
    app = createTestApp();
  });

  afterEach(async () => {
    rmSync(dir, { recursive: true, force: true });
    await closeAppRuntime();
  });

  it("offers a plugin's tools to bots only once the owner approves it, and takes them back when it is switched off", async () => {
    write("quick-notes", NOTES);
    expect((await list()).plugins[0]).toMatchObject({ status: "waiting", tools: [] });
    expect(offered()).toEqual([]);

    expect(await approve("quick-notes")).toMatchObject({
      status: "running",
      tools: ["quick_notes_add", "quick_notes_count"],
    });
    expect(offered()).toEqual(["quick_notes_add", "quick_notes_count"]);

    await api(app, "/api/v1/owner-plugins/quick-notes/approval", {
      method: "DELETE",
      token: ownerToken,
    });
    expect(offered()).toEqual([]);
  });

  it("asks the owner before a bot uses one, and only in the owner's own turn", async () => {
    write("quick-notes", NOTES);
    await approve("quick-notes");
    const [add] = createPluginToolsToolkit(ownerPluginTools()).tools;
    expect(defaultPermission(add!)).toBe("ask");
    expect(appRoot().runtime!.capabilityInfo("plugin-tools")).toMatchObject({ cataloged: true });
  });

  it("runs the plugin's code with the bot's arguments and returns what it returns", async () => {
    write("quick-notes", NOTES);
    await approve("quick-notes");

    const added = await botCalls("quick_notes_add", { text: "buy milk" });
    expect(added).toMatchObject({ name: "quick_notes_add", status: "done" });
    expect(await ownerPluginTools()[1]!.run({})).toBe("1 notes");

    const refused = await botCalls("quick_notes_add", { text: "" });
    expect(refused).toMatchObject({ name: "quick_notes_add", status: "error" });
    expect(await ownerPluginTools()[1]!.run({})).toBe("1 notes");
  });

  it("keeps the approved tools when the files change, until the change is approved", async () => {
    write("quick-notes", NOTES);
    await approve("quick-notes");
    write("quick-notes", NOTES.replace('name: "count"', 'name: "total"'));

    expect((await list()).plugins[0]).toMatchObject({
      status: "changed",
      tools: ["quick_notes_add", "quick_notes_count"],
    });
    expect(offered()).toEqual(["quick_notes_add", "quick_notes_count"]);

    await approve("quick-notes");
    expect(offered()).toEqual(["quick_notes_add", "quick_notes_total"]);
  });

  it("fails to load a plugin whose tool is malformed, and says which", async () => {
    write("a", 'export default { tools: [{ name: "Bad Name", description: "x", run() {} }] };\n');
    write("b", 'export default { tools: [{ name: "ok", description: "", run() {} }] };\n');
    write("c", 'export default { tools: [{ name: "ok", description: "x" }] };\n');
    write(
      "d",
      'export default { tools: [{ name: "ok", description: "x", parameters: 3, run() {} }] };\n',
    );
    expect([
      (await approve("a")).error,
      (await approve("b")).error,
      (await approve("c")).error,
      (await approve("d")).error,
    ]).toEqual([
      "a/plugin.ts: tool 1 needs a name of lowercase letters, digits and underscores.",
      'b/plugin.ts: the tool "ok" needs a description.',
      'c/plugin.ts: the tool "ok" needs a run(args) function.',
      'd/plugin.ts: the parameters of the tool "ok" must be a JSON Schema object.',
    ]);
    expect(offered()).toEqual([]);
  });

  const COUNTER = `export default {
  tools: [
    {
      name: "bump",
      description: "Count one more.",
      async run(_args: unknown, { store }: { store: { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void> } }) {
        const next = (((await store.get("count")) as number | undefined) ?? 0) + 1;
        await store.set("count", next);
        return \`LABEL \${next}\`;
      },
    },
  ],
  async fetch(_request: Request, { store }: { store: { get(k: string): Promise<unknown>; list(p?: string): Promise<string[]> } }) {
    return Response.json({ count: (await store.get("count")) ?? 0, keys: await store.list() });
  },
};
`;

  const bump = (id: string) =>
    ownerPluginTools()
      .find((tool) => tool.plugin === id)!
      .run({});

  const read = async (id: string) =>
    (
      await app.request(`/api/v1/p/${id}/`, { headers: { authorization: `Bearer ${ownerToken}` } })
    ).json();

  it("gives a plugin a store that its tools and its routes share, and that outlives a restart and an approved change", async () => {
    db.delete(kv).where(like(kv.key, "PLUGIN_DATA:%")).run();
    write("counter", COUNTER.replace("LABEL", "count"));
    await approve("counter");
    expect(await bump("counter")).toBe("count 1");
    expect(await bump("counter")).toBe("count 2");
    expect(await read("counter")).toEqual({ count: 2, keys: ["count"] });

    installAppForTests({ ownerPluginHost: { dir, ports: NODE_PORTS }, ownerPlugins: new Map() });
    await list();
    expect(await bump("counter")).toBe("count 3");

    write("counter", COUNTER.replace("LABEL", "now"));
    await approve("counter");
    expect(await bump("counter")).toBe("now 4");
  });

  it("keeps each plugin's store to itself", async () => {
    db.delete(kv).where(like(kv.key, "PLUGIN_DATA:%")).run();
    write("counter", COUNTER.replace("LABEL", "count"));
    write("other", COUNTER.replace("LABEL", "count"));
    await approve("counter");
    await approve("other");
    await bump("counter");
    await bump("counter");
    expect(await bump("other")).toBe("count 1");
    expect(await read("other")).toEqual({ count: 1, keys: ["count"] });
  });

  it("stores JSON, lists by prefix, deletes, and refuses what does not fit", async () => {
    db.delete(kv).where(like(kv.key, "PLUGIN_DATA:%")).run();
    const store = ownerPluginStore("limits");
    await store.set("note:1", { text: "a", tags: ["x"] });
    await store.set("note:2", "b");
    await store.set("other", 3);
    expect(await store.get("note:1")).toEqual({ text: "a", tags: ["x"] });
    expect(await store.get("missing")).toBeUndefined();
    expect(await store.list("note:")).toEqual(["note:1", "note:2"]);
    await store.delete("note:1");
    expect(await store.list()).toEqual(["note:2", "other"]);

    await expect(store.set("", 1)).rejects.toThrow("A store key is 1 to 200 characters of text.");
    await expect(store.set("big", "x".repeat(100_001))).rejects.toThrow(
      "A stored value is at most 100000 bytes of JSON.",
    );
    await expect(store.set("fn", () => 1)).rejects.toThrow(
      "A stored value must be JSON: text, numbers, lists and objects.",
    );
    for (let n = 0; n < 998; n += 1) await store.set(`k${n}`, n);
    await expect(store.set("one-too-many", 1)).rejects.toThrow(
      "A plugin stores at most 1000 keys.",
    );
    await store.set("other", 4);
    expect(await store.get("other")).toBe(4);
  });
});
