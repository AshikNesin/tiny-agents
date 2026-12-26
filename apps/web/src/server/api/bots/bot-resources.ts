import { and, eq, isNull } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import type { AgentRuntime } from "@tiny-agents/agent";
import { z } from "zod";
import {
  db,
  artifacts,
  chatLog,
  botChats,
  botConnections,
  botGuests,
  botMessages,
  botReleases,
  bots,
  botSkills,
  handoffs,
  llmCalls,
  memories,
  memoryPages,
  notificationLog,
  promptRevisions,
  routineRuns,
  routines,
  tasks,
  skillRevisions,
  uploads,
  vaultAuditEvents,
  vaultItems,
  assistants,
  botCheckins,
  botSelfStarts,
  sandboxRuns,
  voiceCalls,
} from "../../db";
import { revokeLiveAccess } from "../people/live-access";
import { forgetBotInVault } from "../vault/vault.admin.service";
import { findBotRow, type BotRow } from "./bots.conversation";
import { getBrowserSessions } from "../live/browser.sessions";
import {
  browserTargetForBot,
  ownBrowserProfile,
  placedBrowserProfile,
  SHARED_BROWSER_PROFILE,
} from "../live/browser.targets";
import { retireConversation } from "./chats.history";
import {
  computerProfileForBot,
  computerSetupHint,
  getComputerSessions,
} from "../live/computer.sessions";
import { sandboxConfigured } from "../sandbox/sandbox-host";
import { sandboxWorker } from "../../../core-plugins/t3code/server/public";
import { app } from "../../app-root";
import { botBrowserPlaces } from "../live/browser-places";

interface ReleaseContext {
  rt: Pick<AgentRuntime, "abort">;
}

type Columns = readonly AnySQLiteColumn[];

interface Cascade {
  how: "cascade";
  columns: Columns;
}

interface Retained {
  how: "retained";
  reason: string;
  columns?: Columns;
}

type Release = (context: ReleaseContext) => Promise<void>;

interface Released {
  how: "release";
  columns?: Columns;
  keyedBy?: (...args: never[]) => unknown;
  background?: true;
  capture(bot: BotRow): Promise<string>;
  prepare(botId: string, stored: string): Release;
}

type BotResource = Cascade | Retained | Released;

function cascade(...columns: AnySQLiteColumn[]): Cascade {
  return { how: "cascade", columns };
}

function retained(reason: string, columns?: Columns): Retained {
  return { how: "retained", reason, columns };
}

interface Capture<S extends z.ZodType> {
  shape: S;
  read(bot: BotRow): z.infer<S> | Promise<z.infer<S>>;
}

const NOTHING: Capture<z.ZodNull> = { shape: z.null(), read: () => null };

function released<S extends z.ZodType>(entry: {
  columns?: Columns;
  keyedBy?: Released["keyedBy"];
  background?: true;
  capture: Capture<S>;
  release: (botId: string, captured: z.infer<S>, context: ReleaseContext) => Promise<void>;
}): Released {
  const { capture, release, ...claims } = entry;
  return {
    how: "release",
    ...claims,
    capture: async (bot) => JSON.stringify(await capture.read(bot)),
    prepare(botId, stored) {
      const captured = capture.shape.parse(JSON.parse(stored));
      return (context) => release(botId, captured, context);
    },
  };
}

export const BOT_RESOURCES = {
  rows: cascade(
    botChats.botId,
    botMessages.fromBotId,
    botMessages.toBotId,
    botMessages.replyToBotId,
    handoffs.botId,
    botSkills.botId,
    botConnections.botId,
    memories.botId,
    memoryPages.botId,
    promptRevisions.botId,
    botGuests.botId,
    llmCalls.botId,
    artifacts.botId,
    chatLog.botId,
    assistants.botId,
    botCheckins.botId,
    botSelfStarts.botId,
    voiceCalls.botId,
  ),
  chat: released({
    capture: { shape: z.string(), read: (bot) => bot.conversationId },
    release: (_botId, conversationId, { rt }) => retireConversation(rt, conversationId),
  }),
  routines: released({
    columns: [routines.botId],
    capture: {
      shape: z.array(z.object({ conversationId: z.string().nullable() })),
      read: (bot) =>
        db
          .select({ conversationId: routineRuns.conversationId })
          .from(routineRuns)
          .innerJoin(routines, eq(routines.id, routineRuns.routineId))
          .where(and(eq(routines.botId, bot.id), eq(routineRuns.status, "running"))),
    },
    release: async (_botId, owned, { rt }) => {
      await Promise.all(
        owned.map(async ({ conversationId }) => {
          if (conversationId) await retireConversation(rt, conversationId);
        }),
      );
    },
  }),
  browser: released({
    keyedBy: browserTargetForBot,
    background: true,
    capture: NOTHING,
    release: async (botId) => {
      const sessions = getBrowserSessions();
      await Promise.all([
        sessions.closeTab({ profile: SHARED_BROWSER_PROFILE, tab: botId }),
        sessions.close({ profile: ownBrowserProfile(botId), tab: botId }, { wipeProfile: true }),
        ...botBrowserPlaces().map((place) =>
          sessions.close({ profile: placedBrowserProfile(place.id, botId), tab: botId }),
        ),
      ]);
    },
  }),
  desktop: released({
    keyedBy: computerProfileForBot,
    background: true,
    capture: NOTHING,
    release: async (botId) => {
      const computer = getComputerSessions();
      if (computer) return computer.close(ownBrowserProfile(botId), { wipe: true });
      if (sandboxConfigured()) throw new Error(`Desktop not wiped: ${computerSetupHint()}`);
    },
  }),
  vaultGrants: released({
    columns: [vaultItems.botsJson],
    capture: NOTHING,
    release: (botId) => forgetBotInVault(botId),
  }),
  vaultAudit: retained("the audit log outlives what it audits", [vaultAuditEvents.botId]),
  tasks: released({
    columns: [tasks.botId],
    capture: {
      shape: z.array(z.string()),
      read: async (bot) =>
        (
          await db
            .select({ conversationId: tasks.conversationId })
            .from(tasks)
            .where(eq(tasks.botId, bot.id))
        ).flatMap((row) => (row.conversationId === null ? [] : [row.conversationId])),
    },
    release: async (_botId, conversations, { rt }) => {
      await Promise.all(conversations.map((conversation) => retireConversation(rt, conversation)));
    },
  }),
  codingRuns: released({
    background: true,
    capture: {
      shape: z.array(
        z.object({
          handoffId: z.string(),
          repo: z.string().nullable(),
          conversationId: z.string().nullable(),
        }),
      ),
      read: (bot) =>
        db
          .select({
            handoffId: handoffs.id,
            repo: handoffs.repo,
            conversationId: sandboxRuns.conversationId,
          })
          .from(sandboxRuns)
          .innerJoin(handoffs, eq(handoffs.id, sandboxRuns.handoffId))
          .where(and(eq(handoffs.botId, bot.id), isNull(sandboxRuns.removedAt))),
    },
    release: async (_botId, runs, { rt }) => {
      await Promise.all(
        runs.map(async ({ conversationId }) => {
          if (conversationId) await retireConversation(rt, conversationId);
        }),
      );
      const checkouts = runs.flatMap(({ handoffId, repo }) => (repo ? [{ handoffId, repo }] : []));
      if (checkouts.length === 0) return;
      const worker = sandboxWorker();
      if (worker) {
        for (const checkout of checkouts) await worker.discard(checkout);
        return;
      }
      if (sandboxConfigured()) throw new Error("Checkouts not removed: the sandbox worker is off.");
    },
  }),
  notificationLog: retained("the record of notifications sent outlives the bot they were about", [
    notificationLog.botId,
  ]),
  skillHistory: retained(
    "a skill's revision history keeps naming the bot that wrote each revision after the bot is gone",
    [skillRevisions.botId],
  ),
  history: retained(
    "PRD §5.1: conversation history (the current chat, past chats, routines) and the uploads its messages attach stay in agent.db; Phase 2 adds cleanup",
    [uploads.botId],
  ),
  liveAccess: released({
    capture: NOTHING,
    release: async (botId) => revokeLiveAccess({ botId }),
  }),
} satisfies Record<string, BotResource>;

type Owed = typeof botReleases.$inferSelect;

export async function settleBotReleases(): Promise<void> {
  await Promise.all(app().backgroundBotReleases);
}

function releasedEntry(resource: string): Released | undefined {
  const entry: BotResource | undefined = (BOT_RESOURCES as Record<string, BotResource>)[resource];
  return entry?.how === "release" ? entry : undefined;
}

function prepare({ botId, resource, captured }: Owed): Release | undefined {
  const entry = releasedEntry(resource);
  if (!entry) {
    logger.warn({ botId, resource }, "Dropping a release owed by a resource kind that is gone");
    return undefined;
  }
  try {
    return entry.prepare(botId, captured);
  } catch (error) {
    logger.warn({ error, botId, resource }, "Dropping an owed release whose record does not parse");
    return undefined;
  }
}

async function runRelease(owed: Owed, rt: ReleaseContext["rt"]): Promise<void> {
  const { botId, resource } = owed;
  try {
    await prepare(owed)?.({ rt });
    await db
      .delete(botReleases)
      .where(and(eq(botReleases.botId, botId), eq(botReleases.resource, resource)));
  } catch (error) {
    logger.warn({ error, botId, resource }, "Failed to release a deleted bot's resource");
  }
}

const isBackground = ({ resource }: Owed) => releasedEntry(resource)?.background === true;

export async function releaseBot(id: string, rt: ReleaseContext["rt"]): Promise<BotRow> {
  const bot = await findBotRow(id);
  const entries: [string, BotResource][] = Object.entries(BOT_RESOURCES);
  const owed = await Promise.all(
    entries.flatMap(([resource, entry]) =>
      entry.how === "release"
        ? [entry.capture(bot).then((captured) => ({ botId: bot.id, resource, captured }))]
        : [],
    ),
  );
  const { deleted, rows } = db.transaction((tx) => {
    const [deleted] = tx.delete(bots).where(eq(bots.id, bot.id)).returning().all();
    if (!deleted) throw Boom.notFound("Record not found");
    return { deleted, rows: tx.insert(botReleases).values(owed).returning().all() };
  });
  const backgroundReleases = app().backgroundBotReleases;
  for (const row of rows.filter(isBackground)) {
    const pending = runRelease(row, rt).finally(() => backgroundReleases.delete(pending));
    backgroundReleases.add(pending);
  }
  await Promise.all(rows.filter((row) => !isBackground(row)).map((row) => runRelease(row, rt)));
  return deleted;
}

export async function sweepBotReleases(rt: ReleaseContext["rt"]): Promise<void> {
  const owed = await db.select().from(botReleases);
  await Promise.all(owed.map((row) => runRelease(row, rt)));
}
