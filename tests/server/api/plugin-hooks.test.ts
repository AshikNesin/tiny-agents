import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { fauxAssistantMessage, fauxText, TEST_MODEL } from "../../../packages/agent/src/testing";
import { ownerPluginStore } from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.data";
import {
  NODE_PORTS,
  type OwnerPluginPorts,
} from "../../../apps/web/src/server/api/owner-plugins/owner-plugins.load";
import { turnLifecycle } from "../../../apps/web/src/server/api/bots/bots.settled";
import { pluginHooks, plugins, startPlugins } from "../../../apps/web/src/server/plugins";
import type { AgentRuntime } from "../../../packages/agent/src";
import { installAppForTests } from "../../../apps/web/src/server/app-root";
import { db, kv } from "../../../apps/web/src/server/db";
import type { OwnerPlugins } from "../../../apps/web/src/shared/api/owner-plugins";
import { api, createTestApp, type TestApp } from "../helpers";
import { authToken, closeAppRuntime, openAppRuntime, resetAppTables } from "../fixtures";
import { until } from "../fixtures/until";

const ownerToken = await authToken("plugin-hooks-owner@example.com", 993_601);

const LOGBOOK = `type Store = { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void> };
const add = async (store: Store, line: string) =>
  store.set("log", [...(((await store.get("log")) as string[] | undefined) ?? []), line]);

export default {
  on: {
    "message.received": ({ text }: { text: string }, { store }: { store: Store }) =>
      add(store, \`heard \${text}\`),
    "turn.ended": ({ reply }: { reply: string }, { store }: { store: Store }) =>
      add(store, \`replied \${reply}\`),
  },
  every: {
    minutes: 15,
    run: ({ store }: { store: Store }) => add(store, "LABEL"),
  },
};
`;

describe("a run-time plugin that listens and runs on a timer", () => {
  let app: TestApp;
  let dir: string;
  let stopSettled: () => Promise<void>;
  let runtime: AgentRuntime;
  let timers: { ms: number; run: () => void; stopped: boolean }[];

  const ports = (): OwnerPluginPorts => ({
    ...NODE_PORTS,
    every(ms, run) {
      const timer = { ms, run, stopped: false };
      timers.push(timer);
      return () => {
        timer.stopped = true;
      };
    },
  });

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

  const log = () => ownerPluginStore("logbook").get("log");

  beforeEach(async () => {
    const turns = turnLifecycle();
    runtime = await openAppRuntime({
      hooks: () => [...pluginHooks(), turns.hooks],
      respondWith: () => fauxAssistantMessage([fauxText("Hello back.")]),
    });
    await resetAppTables();
    db.delete(kv).where(like(kv.key, "OWNER_PLUGIN:%")).run();
    db.delete(kv).where(like(kv.key, "PLUGIN_DATA:%")).run();
    dir = mkdtempSync(path.join(tmpdir(), "plugin-hooks-test-"));
    timers = [];
    installAppForTests({ ownerPluginHost: { dir, ports: ports() }, ownerPlugins: new Map() });
    const started = startPlugins(
      { runtime, sideCaller: undefined },
      plugins().filter((plugin) => plugin.id === "plugin-builder"),
    );
    const stopTurns = turns.start(runtime, { listeners: started.listeners });
    stopSettled = async () => {
      stopTurns();
      await started.stop();
    };
    app = createTestApp();
  });

  afterEach(async () => {
    await stopSettled();
    rmSync(dir, { recursive: true, force: true });
    await closeAppRuntime();
  });

  it("hears a message arrive and the bot's reply, in any chat", async () => {
    write("logbook", LOGBOOK);
    await approve("logbook");
    const ref = await runtime.createConversation({ modelId: TEST_MODEL, systemPrompt: "" });
    await runtime.submit(ref, { requestId: "r1", text: "Good morning" });
    await until(async () => ((await log()) as string[] | undefined)?.length === 2, "both events");
    expect(await log()).toEqual(["heard Good morning", "replied Hello back."]);
  });

  it("runs its timer at the interval it names, and stops it when the plugin changes or is switched off", async () => {
    write("logbook", LOGBOOK.replace("LABEL", "tick"));
    await approve("logbook");
    expect(timers.map(({ ms, stopped }) => ({ ms, stopped }))).toEqual([
      { ms: 900_000, stopped: false },
    ]);
    timers[0]!.run();
    await until(async () => (await log()) !== undefined, "the first tick");
    expect(await log()).toEqual(["tick"]);

    write("logbook", LOGBOOK.replace("LABEL", "tock"));
    await approve("logbook");
    expect(timers.map(({ stopped }) => stopped)).toEqual([true, false]);
    timers[1]!.run();
    await until(async () => ((await log()) as string[]).length === 2, "the second tick");
    expect(await log()).toEqual(["tick", "tock"]);

    await api(app, "/api/v1/owner-plugins/logbook/approval", {
      method: "DELETE",
      token: ownerToken,
    });
    expect(timers.map(({ stopped }) => stopped)).toEqual([true, true]);
  });

  it("refuses an event it does not know and a timer faster than a minute", async () => {
    write("logbook", `export default { on: { "bot.deleted": () => {} } };\n`);
    expect((await approve("logbook")).error).toBe(
      'logbook/plugin.ts: on takes functions named message.received, turn.ended, tool.finished; "bot.deleted" is not one.',
    );
    write("logbook", `export default { every: { minutes: 0.1, run() {} } };\n`);
    expect((await approve("logbook")).error).toBe(
      "logbook/plugin.ts: every needs minutes of 1 or more.",
    );
    expect(timers).toEqual([]);
  });
});
