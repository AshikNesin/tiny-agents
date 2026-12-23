import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { eq, getTableName, is, sql } from "drizzle-orm";
import { getTableConfig, SQLiteTable, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { logger } from "@groot/core/logger";
import * as schema from "../../../apps/web/src/server/db";
import {
  db,
  botReleases,
  handoffs,
  notificationLog,
  sandboxRuns,
  skillRevisions,
  skills,
  uploads,
  vaultAuditEvents,
  vaultItems,
  tasks,
} from "../../../apps/web/src/server/db";
import {
  BOT_RESOURCES,
  settleBotReleases,
  sweepBotReleases,
} from "../../../apps/web/src/server/api/bots/bot-resources";
import { conversationRef } from "../../../apps/web/src/server/api/bots/bots.conversation";
import { setBrowserSessionsForTests } from "../../../apps/web/src/server/api/bots/browser.sessions";
import { setComputerSessionsForTests } from "../../../apps/web/src/server/api/bots/computer.sessions";
import { holdLiveAccess } from "../../../apps/web/src/server/api/people/live-access";
import { app as appRoot } from "../../../apps/web/src/server/app-root";
import { botChannel } from "../../../apps/web/src/server/api/bots/bots.channel";
import { startSandboxWorker } from "../../../apps/web/src/core-plugins/t3code/server/handoffs.sandbox";
import { fakeGitHub } from "../t3code/fake-github";
import { fakeSandbox } from "../t3code/fake-sandbox";
import {
  createBrowserSessions,
  type BrowserSession,
  type BrowserSessions,
  type BrowserTransport,
} from "../../../packages/agent/src/toolkits/browser";
import {
  createComputerSessions,
  type ComputerSessions,
} from "../../../packages/agent/src/toolkits/computer";
import type { AgentRuntime } from "../../../packages/agent/src/index";
import { fakeComputer, type FakeComputer } from "../computer-sdk/computer-fakes";
import { api, createTestApp } from "../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  seedBot,
  seedRoutineRun,
  spyOnRuntime,
  type SeededBot,
  type SpiedRuntime,
} from "../fixtures";

const RESOURCES = "BOT_RESOURCES (apps/web/src/server/api/bots/bot-resources.ts)";
const BOT_ID_COLUMN = /(^|_)bots?_(id|json)$/;
const OWED_RELEASES = "bot_releases.bot_id";

type Kind = keyof typeof BOT_RESOURCES;
type Entry = (typeof BOT_RESOURCES)[Kind];
const entries = Object.entries(BOT_RESOURCES) as [Kind, Entry][];

const tables = Object.values(schema as Record<string, unknown>).filter(
  (value): value is SQLiteTable => is(value, SQLiteTable),
);

const columnName = (column: AnySQLiteColumn) => `${getTableName(column.table)}.${column.name}`;

function botIdColumns(): string[] {
  return tables.flatMap((table) => {
    const config = getTableConfig(table);
    const toBots = new Set(
      config.foreignKeys.flatMap((foreignKey) => {
        const reference = foreignKey.reference();
        return getTableName(reference.foreignTable) === "bots"
          ? reference.columns.map((column) => column.name)
          : [];
      }),
    );
    return config.columns
      .filter((column) => toBots.has(column.name) || BOT_ID_COLUMN.test(column.name))
      .map((column) => `${config.name}.${column.name}`)
      .filter((column) => column !== OWED_RELEASES);
  });
}

function forBotFunctions(dir = "apps/web/src/server"): { name: string; file: string }[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return forBotFunctions(path);
    if (!path.endsWith(".ts")) return [];
    const source = readFileSync(path, "utf8");
    return [
      ...source.matchAll(/export\s+(?:async\s+)?(?:function\s*\*?|const)\s+(\w+ForBot)\b/g),
    ].map((match) => ({ name: match[1]!, file: path }));
  });
}

describe(RESOURCES, () => {
  it("claims every column holding bot ids exactly once", () => {
    const claims = new Map<string, Kind[]>();
    for (const [kind, entry] of entries) {
      for (const column of entry.columns ?? []) {
        claims.set(columnName(column), [...(claims.get(columnName(column)) ?? []), kind]);
      }
    }
    const problems = botIdColumns().flatMap((column) => {
      const owners = claims.get(column) ?? [];
      if (owners.length === 1) return [];
      return owners.length === 0
        ? [
            `${column} holds bot ids, but no entry in ${RESOURCES} claims it. Add it to the entry that releases it, the cascade entry, or a retained entry saying why it stays.`,
          ]
        : [`${column} is claimed by ${owners.join(" and ")} in ${RESOURCES}. One entry each.`];
    });
    expect(problems).toEqual([]);
  });

  it("claims as cascade only columns whose foreign key deletes them with the bot", () => {
    const problems = entries.flatMap(([kind, entry]) =>
      entry.how !== "cascade"
        ? []
        : entry.columns.flatMap((column) => {
            const cascades = getTableConfig(column.table as SQLiteTable).foreignKeys.some(
              (foreignKey) => {
                const reference = foreignKey.reference();
                return (
                  foreignKey.onDelete === "cascade" &&
                  getTableName(reference.foreignTable) === "bots" &&
                  reference.columns.some((local) => local.name === column.name)
                );
              },
            );
            return cascades
              ? []
              : [
                  `${columnName(column)} is in ${RESOURCES} entry ${kind} (cascade), but no foreign key to bots.id deletes it with the bot. Release it instead.`,
                ];
          }),
    );
    expect(problems).toEqual([]);
  });

  it("names every exported …ForBot key function in some entry's keyedBy", () => {
    const keyed = new Set(
      entries.flatMap(([, entry]) =>
        entry.how === "release" && entry.keyedBy ? [entry.keyedBy.name] : [],
      ),
    );
    const problems = forBotFunctions()
      .filter(({ name }) => !keyed.has(name))
      .map(
        ({ name, file }) =>
          `${name} (${file}) names something a bot owns, but no entry in ${RESOURCES} has keyedBy: ${name}. Add a release entry for it.`,
      );
    expect(problems).toEqual([]);
  });
});

const token = await authToken("bot-resources-test@example.com");
const app = createTestApp();
const deleteBot = (id: string) => api(app, `/api/v1/bots/${id}`, { method: "DELETE", token });

function fakeBrowser() {
  const closed: string[] = [];
  let tabs = 0;
  const tab = (name: string): BrowserSession => ({
    url: () => "about:blank",
    navigate: async (url) => ({ url, status: 200 }),
    snapshot: async () => "",
    click: async () => ({ url: "about:blank" }),
    type: async () => ({ url: "about:blank" }),
    press: async () => {},
    scroll: async () => {},
    screenshot: async () => ({ data: "" }),
    close: async () => {
      closed.push(name);
    },
    openTab: async () => tab(`tab-${++tabs}`),
  });
  const wiped: string[] = [];
  const transport: BrowserTransport = Object.assign(async (profile: string) => tab(profile), {
    wipe: async (profile: string) => {
      wiped.push(profile);
    },
  });
  return { transport, closed, wiped };
}

interface World {
  bot: SeededBot;
  other: SeededBot;
  rt: AgentRuntime;
  spied: SpiedRuntime;
  browser: BrowserSessions;
  closedTabs: string[];
  wipedBrowsers: string[];
  computer: ComputerSessions;
  desktops: FakeComputer;
}

type Check = () => Promise<void>;

type SeededKind = {
  [K in Kind]: (typeof BOT_RESOURCES)[K]["how"] extends "cascade" ? never : K;
}[Kind];

const seeds: Record<SeededKind, (world: World) => Promise<Check>> = {
  async chat({ bot, spied }) {
    return async () => {
      expect(spied.abort).toHaveBeenCalledWith(conversationRef(bot.conversationId));
    };
  },
  async routines({ bot, rt, spied }) {
    const conversation = String(
      await rt.createConversation({ modelId: bot.modelId ?? "test-model", systemPrompt: "" }),
    );
    await seedRoutineRun(
      {
        botId: bot.id,
        name: "digest",
        prompt: "Summarize.",
        schedule: { kind: "interval", minutes: 60 },
      },
      conversation,
    );
    return async () => {
      expect(spied.abort).toHaveBeenCalledWith(conversationRef(conversation));
    };
  },
  async tasks({ bot, rt, spied }) {
    const conversation = String(
      await rt.createConversation({ modelId: bot.modelId ?? "test-model", systemPrompt: "" }),
    );
    const [task] = await db
      .insert(tasks)
      .values({ title: "Book a table", botId: bot.id, conversationId: conversation })
      .returning();
    return async () => {
      expect(spied.abort).toHaveBeenCalledWith(conversationRef(conversation));
      const kept = await db.select().from(tasks).where(eq(tasks.id, task!.id));
      expect(kept.map((row) => [row.title, row.botId])).toEqual([["Book a table", null]]);
    };
  },
  async browser({ bot, other, browser, closedTabs, wipedBrowsers }) {
    const own = { profile: `bot-${bot.id}`, tab: bot.id };
    await browser.acquire(own);
    await browser.close(own);
    await browser.acquire({ profile: "shared", tab: other.id });
    await browser.acquire({ profile: "shared", tab: bot.id });
    return async () => {
      expect(closedTabs).toContain("tab-1");
      expect(browser.peek({ profile: "shared", tab: bot.id })).toBeUndefined();
      expect(browser.peek({ profile: "shared", tab: other.id })).toBeDefined();
      expect(wipedBrowsers).toEqual([own.profile]);
    };
  },
  async desktop({ bot, computer, desktops }) {
    await computer.acquire(`bot-${bot.id}`);
    await computer.acquire("shared");
    return async () => {
      expect(desktops.wiped).toContain(`bot-${bot.id}`);
      expect(computer.get(`bot-${bot.id}`)).toBeUndefined();
      expect(computer.get("shared")).toBeDefined();
      expect(desktops.wiped).not.toContain("shared");
    };
  },
  async vaultGrants({ bot, other }) {
    const item = (handle: string, bots: string[]) => ({
      handle,
      kind: "api_key",
      backend: "local",
      externalId: handle,
      label: handle,
      botsJson: JSON.stringify(bots),
    });
    await db
      .insert(vaultItems)
      .values([
        item("both", [bot.id, other.id]),
        item("only", [bot.id]),
        { ...item("broken", []), botsJson: "not json" },
      ]);
    return async () => {
      const grants = await db
        .select({ handle: vaultItems.handle, bots: vaultItems.botsJson })
        .from(vaultItems);
      expect(Object.fromEntries(grants.map((row) => [row.handle, row.bots]))).toEqual({
        both: JSON.stringify([other.id]),
        only: "[]",
        broken: "not json",
      });
    };
  },
  async vaultAudit({ bot }) {
    await db
      .insert(vaultAuditEvents)
      .values({ handle: "gone", botId: bot.id, tool: "vault_use", target: "x", outcome: "used" });
    return async () => {
      expect(
        await db.select().from(vaultAuditEvents).where(eq(vaultAuditEvents.botId, bot.id)),
      ).toHaveLength(1);
    };
  },
  async notificationLog({ bot }) {
    await db.insert(notificationLog).values({
      event: "approval.requested",
      category: "needs_input",
      channel: "pushover",
      dedupeKey: `approval:${bot.id}`,
      botId: bot.id,
      title: "Approve?",
      priority: 0,
      status: "sent",
    });
    return async () => {
      const kept = await db.select().from(notificationLog).where(eq(notificationLog.botId, bot.id));
      expect(kept).toHaveLength(1);
    };
  },
  async skillHistory({ bot }) {
    const [skill] = await db
      .insert(skills)
      .values({ name: "bot-written", description: "d", body: "b" })
      .returning();
    await db.insert(skillRevisions).values({
      skillId: skill!.id,
      revision: 1,
      source: "tool",
      botId: bot.id,
      description: "d",
      body: "b",
    });
    return async () => {
      const kept = await db.select().from(skillRevisions).where(eq(skillRevisions.botId, bot.id));
      expect(kept.map((row) => [row.skillId, row.revision])).toEqual([[skill!.id, 1]]);
    };
  },
  async history({ bot, rt }) {
    const ref = conversationRef(bot.conversationId);
    await rt.submit(ref, { requestId: "remember", text: "Remember this." });
    const said = async () =>
      (await rt.readChat(ref)).messages.some(
        (message) => message.role === "user" && message.text === "Remember this.",
      );
    await vi.waitFor(async () => expect(await said()).toBe(true));
    await db.insert(uploads).values({
      kind: "file",
      name: "notes.txt",
      mimeType: "text/plain",
      size: 5,
      storageKey: `chat/${bot.id}/original`,
      botId: bot.id,
    });
    return async () => {
      expect(await said()).toBe(true);
      expect(await db.$count(uploads, eq(uploads.botId, bot.id))).toBe(1);
    };
  },
  async codingRuns({ bot, other, rt, spied }) {
    const sandbox = fakeSandbox();
    appRoot().t3code.sandbox = startSandboxWorker({
      runtime: rt,
      channel: botChannel(rt),
      connection: () => sandbox.connection,
      github: fakeGitHub().reader,
    });
    const conversation = String(
      await rt.createConversation({ modelId: bot.modelId ?? "test-model", systemPrompt: "" }),
    );
    const run = (id: string, botId: string, more: { removedAt?: Date } = {}) =>
      db.transaction((tx) => {
        tx.insert(handoffs)
          .values({
            id,
            botId,
            idempotencyKey: id,
            title: "Fix the cart",
            brief: "Goal: fix the cart",
            status: "running",
            repo: "acme/shop",
            worker: "sandbox",
          })
          .run();
        tx.insert(sandboxRuns)
          .values({ handoffId: id, branch: `ta/${id}`, phase: "working", ...more })
          .run();
      });
    run("code-mine", bot.id);
    run("code-tidied", bot.id, { removedAt: new Date() });
    run("code-theirs", other.id);
    await db
      .update(sandboxRuns)
      .set({ conversationId: conversation })
      .where(eq(sandboxRuns.handoffId, "code-mine"));
    return async () => {
      expect(spied.abort).toHaveBeenCalledWith(conversationRef(conversation));
      const removed = sandbox.ran(/worktree remove/).map((ran) => ran.command);
      expect(removed).toHaveLength(1);
      expect(removed[0]).toContain("code-mine");
    };
  },
  async liveAccess({ bot, other }) {
    const closed = vi.fn();
    const otherClosed = vi.fn();
    holdLiveAccess({ userId: 1, botId: bot.id }, closed);
    const releaseOther = holdLiveAccess({ userId: 1, botId: other.id }, otherClosed);
    expect(closed, "held before the delete").not.toHaveBeenCalled();
    return async () => {
      expect(closed).toHaveBeenCalledOnce();
      expect(otherClosed).not.toHaveBeenCalled();
      releaseOther();
    };
  },
};

async function holds(column: AnySQLiteColumn, botId: string): Promise<boolean> {
  const where = column.name.endsWith("_json")
    ? sql`json_valid(${column}) and exists (select 1 from json_each(${column}) where value = ${botId})`
    : sql`${column} = ${botId}`;
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(column.table as SQLiteTable)
    .where(where);
  return row!.count > 0;
}

describe("deleting a bot", () => {
  let world: World;

  beforeEach(async () => {
    await resetAppTables();
    const rt = await openAppRuntime();
    const spied = spyOnRuntime(rt);
    const fake = fakeBrowser();
    const browser = createBrowserSessions({ transport: fake.transport });
    setBrowserSessionsForTests(browser);
    const desktops = fakeComputer();
    const computer = createComputerSessions({
      transport: desktops.transport,
      width: 1280,
      height: 800,
    });
    setComputerSessionsForTests(computer);
    world = {
      bot: await seedBot({ browserProfile: "own" }),
      other: await seedBot(),
      rt,
      spied,
      browser,
      closedTabs: fake.closed,
      wipedBrowsers: fake.wiped,
      computer,
      desktops,
    };
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await world.browser.closeAll();
    await world.computer.closeAll();
    setBrowserSessionsForTests(undefined);
    setComputerSessionsForTests(undefined);
    appRoot().t3code.sandbox = undefined;
    await closeAppRuntime();
    await resetAppTables();
  });

  async function seedThenSwitchToShared(): Promise<Map<SeededKind, Check>> {
    const checks = new Map<SeededKind, Check>();
    for (const kind of Object.keys(seeds) as SeededKind[]) {
      checks.set(kind, await seeds[kind](world));
    }
    const switched = await api(app, `/api/v1/bots/${world.bot.id}`, {
      method: "PATCH",
      json: { browserProfile: "shared" },
      token,
    });
    expect(switched.status).toBe(200);
    return checks;
  }

  it("has a seed for every released and retained kind", () => {
    const missing = entries
      .filter(([kind, entry]) => entry.how !== "cascade" && !(kind in seeds))
      .map(
        ([kind]) =>
          `${RESOURCES} entry ${kind} has no seed in tests/server/api/bot-resources.test.ts. Add one that gives the bot one and checks it went, or stayed.`,
      );
    expect(missing).toEqual([]);
  });

  it("releases every released kind, keeps every retained one, and leaves no claimed bot id", async () => {
    const checks = await seedThenSwitchToShared();
    const claimed = entries.flatMap(([, entry]) =>
      (entry.columns ?? []).map((column) => ({ column, how: entry.how })),
    );
    for (const { column, how } of claimed) {
      if (how !== "cascade")
        expect(await holds(column, world.bot.id), columnName(column)).toBe(true);
    }

    expect((await deleteBot(world.bot.id)).status).toBe(200);
    await settleBotReleases();

    for (const { column, how } of claimed) {
      expect(await holds(column, world.bot.id), columnName(column)).toBe(how === "retained");
    }
    for (const check of checks.values()) await check();
  });

  it("logs a failing release with its kind, runs the others, and still deletes", async () => {
    const warn = vi.spyOn(logger, "warn");
    const checks = await seedThenSwitchToShared();
    vi.spyOn(world.browser, "closeTab").mockRejectedValue(new Error("browser gone"));

    expect((await deleteBot(world.bot.id)).status).toBe(200);
    await settleBotReleases();

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ botId: world.bot.id, resource: "browser" }),
      "Failed to release a deleted bot's resource",
    );
    for (const [kind, check] of checks) if (kind !== "browser") await check();
  });

  it("answers before the releases that wait on the sandbox VM finish", async () => {
    let finish!: () => void;
    const hung = new Promise<void>((resolve) => (finish = resolve));
    vi.spyOn(world.browser, "close").mockReturnValue(hung);
    vi.spyOn(world.computer, "close").mockReturnValue(hung);

    expect((await deleteBot(world.bot.id)).status).toBe(200);

    expect(world.spied.abort).toHaveBeenCalledWith(conversationRef(world.bot.conversationId));
    let settled = false;
    const settling = settleBotReleases().then(() => (settled = true));
    for (let tick = 0; tick < 20; tick++) await Promise.resolve();
    expect(settled).toBe(false);
    finish();
    await settling;
  });

  it("answers 404 for a bot already deleted and releases nothing again", async () => {
    expect((await deleteBot(world.bot.id)).status).toBe(200);
    await settleBotReleases();
    vi.clearAllMocks();
    const closeTab = vi.spyOn(world.browser, "closeTab");
    const closeDesktop = vi.spyOn(world.computer, "close");

    expect((await deleteBot(world.bot.id)).status).toBe(404);

    expect(world.spied.abort).not.toHaveBeenCalled();
    expect(closeTab).not.toHaveBeenCalled();
    expect(closeDesktop).not.toHaveBeenCalled();
  });

  const owed = async () =>
    (await db.select({ resource: botReleases.resource }).from(botReleases))
      .map((row) => row.resource)
      .sort();

  it("runs every release that failed again at the next boot, and only once", async () => {
    const checks = await seedThenSwitchToShared();
    const releases = entries.flatMap(([kind, entry]) =>
      entry.how === "release"
        ? [
            {
              kind,
              prepare: vi
                .spyOn(entry, "prepare")
                .mockReturnValueOnce(() => Promise.reject(new Error("crash"))),
            },
          ]
        : [],
    );

    expect((await deleteBot(world.bot.id)).status).toBe(200);
    await settleBotReleases();
    expect(await owed()).toEqual(releases.map(({ kind }) => kind).sort());
    expect(await holds(vaultItems.botsJson, world.bot.id), "vault grant left behind").toBe(true);

    await sweepBotReleases(world.rt);

    expect(await owed()).toEqual([]);
    for (const check of checks.values()) await check();
    await sweepBotReleases(world.rt);
    for (const { kind, prepare } of releases) expect(prepare, kind).toHaveBeenCalledTimes(2);
  });

  it("drops a record that no longer parses and still runs the others", async () => {
    const warn = vi.spyOn(logger, "warn");
    await db.delete(schema.bots).where(eq(schema.bots.id, world.bot.id));
    await db.insert(botReleases).values([
      { botId: world.bot.id, resource: "chat", captured: "{not json" },
      { botId: world.bot.id, resource: "routines", captured: JSON.stringify("oops") },
      { botId: world.bot.id, resource: "browser", captured: "null" },
    ]);

    await sweepBotReleases(world.rt);

    expect(world.wipedBrowsers, "browser released beside the bad records").toEqual([
      `bot-${world.bot.id}`,
    ]);
    expect(await owed()).toEqual([]);
    for (const resource of ["chat", "routines"]) {
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ botId: world.bot.id, resource }),
        "Dropping an owed release whose record does not parse",
      );
    }
  });

  it("keeps the desktop owed while the sandbox's desktop config is wrong", async () => {
    vi.stubEnv("SANDBOX_HOST", "sandbox.test");
    vi.stubEnv("COMPUTER_DESKTOP_SIZE", "huge");
    setComputerSessionsForTests(undefined);

    expect((await deleteBot(world.bot.id)).status).toBe(200);
    await settleBotReleases();
    expect(await owed()).toEqual(["desktop"]);

    vi.unstubAllEnvs();
    setComputerSessionsForTests(world.computer);
    await sweepBotReleases(world.rt);

    expect(world.desktops.wiped).toContain(`bot-${world.bot.id}`);
    expect(await owed()).toEqual([]);
  });

  it("owes no desktop when no sandbox is configured", async () => {
    vi.stubEnv("SANDBOX_HOST", "");
    setComputerSessionsForTests(undefined);

    expect((await deleteBot(world.bot.id)).status).toBe(200);
    await settleBotReleases();

    expect(await owed()).toEqual([]);
  });

  it("wipes the desktop at the next boot when the sandbox failed the wipe", async () => {
    const profile = `bot-${world.bot.id}`;
    await world.computer.acquire(profile);
    vi.spyOn(world.desktops.transport, "wipe").mockRejectedValueOnce(new Error("sandbox down"));

    expect((await deleteBot(world.bot.id)).status).toBe(200);
    await settleBotReleases();
    expect(world.desktops.wiped).not.toContain(profile);
    expect(await owed()).toEqual(["desktop"]);

    await sweepBotReleases(world.rt);

    expect(world.desktops.wiped).toContain(profile);
    expect(await owed()).toEqual([]);
  });

  it("releases at the next boot what a process stopped mid-release left behind", async () => {
    const own = { profile: `bot-${world.bot.id}`, tab: world.bot.id };
    await world.browser.acquire(own);
    await world.computer.acquire(own.profile);
    let stop!: () => void;
    const forever = new Promise<void>((resolve) => (stop = resolve));
    vi.spyOn(world.browser, "close").mockReturnValue(forever);
    vi.spyOn(world.computer, "close").mockReturnValue(forever);

    expect((await deleteBot(world.bot.id)).status).toBe(200);
    expect(await owed()).toEqual(["browser", "desktop"]);

    await closeAppRuntime();
    const rt = await openAppRuntime();
    const restarted = fakeBrowser();
    const browser = createBrowserSessions({ transport: restarted.transport });
    setBrowserSessionsForTests(browser);
    const desktops = fakeComputer();
    const computer = createComputerSessions({
      transport: desktops.transport,
      width: 1280,
      height: 800,
    });
    setComputerSessionsForTests(computer);
    world = { ...world, rt, browser, computer, desktops };
    await sweepBotReleases(rt);

    expect(restarted.wiped).toEqual([own.profile]);
    expect(desktops.wiped).toContain(own.profile);
    expect(await owed()).toEqual([]);
    stop();
    await settleBotReleases();
  });
});
