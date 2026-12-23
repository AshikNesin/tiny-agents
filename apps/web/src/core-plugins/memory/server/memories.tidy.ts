import { eq } from "drizzle-orm";
import { z } from "zod";
import { logger } from "@groot/core/logger";
import { registerJobHandler } from "@groot/jobs/server/worker";
import { scheduleJob } from "@groot/jobs/server/queue";
import { MEMORY_PAGE_LIMITS } from "@tiny-agents/agent";
import { app } from "../../../server/app-root";
import { bots, db, type MemoryPageRow } from "../../../server/db";
import type { SideCaller } from "../../../server/api/bots/side-call";
import { ownerDisplayName } from "../../../server/api/people/people.service";
import {
  latestBotPageUpdate,
  listVisibleBotPages,
  MEMORY_MD_PATH,
  softDeleteMemoryPage,
  upsertMemoryPage,
  USER_MD_PATH,
} from "./memories.pages";
import type { MemoryDreamResult } from "../contract";

const MEMORY_TIDY_JOB = "memory-tidy";
const MEMORY_TIDY_CRON = "30 3 * * *";
const TIDY_TIMEOUT_MS = 60_000;

const dreamPlanSchema = z.object({
  updates: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(120),
        action: z.enum(["upsert", "delete"]).default("upsert"),
        content: z.string().max(MEMORY_PAGE_LIMITS.topicMd).optional(),
        summary: z.string().max(MEMORY_PAGE_LIMITS.summaryMax).optional(),
        reason: z.string().trim().max(160).optional(),
      }),
    )
    .max(12)
    .default([]),
});

type DreamPlan = z.infer<typeof dreamPlanSchema>;

function buildDreamPrompt(
  botName: string,
  ownerName: string | undefined,
  pages: readonly MemoryPageRow[],
  today: string,
): string {
  const rendered = pages.map(
    (p) => `### ${p.path} (${p.content.length} chars)\n${p.content || "(empty)"}`,
  );
  return [
    `You are the Dream consolidation pass for an assistant named ${botName}${ownerName ? ` (owner: ${ownerName})` : ""}. You have no tools. Today is ${today}.`,
    "",
    "Current Markdown memory pages:",
    ...rendered,
    "",
    "Consolidate only clear improvements:",
    `- Keep USER.md under ${MEMORY_PAGE_LIMITS.userMd} chars (shared across all bots) and MEMORY.md under ${MEMORY_PAGE_LIMITS.memoryMd} chars (this bot).`,
    "- Merge duplicate bullets, resolve contradictions in place (keep the newer fact), and remove expired (until YYYY-MM-DD) items whose date has passed.",
    "- If MEMORY.md or USER.md is getting crowded, move detailed project/domain notes into topics/<kebab-slug>.md or shared/<kebab-slug>.md.",
    "- Leave pages alone when they are already clean. Never invent facts. Never delete more than half of a page unless items are clearly expired or duplicated.",
    'Return ONLY JSON: {"updates":[{"path":"MEMORY.md","action":"upsert","content":"...","summary":"optional","reason":"Merged duplicate notes"}]}. Return {"updates":[]} when nothing needs consolidation.',
  ].join("\n");
}

function parseDreamPlan(reply: string): DreamPlan | null {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start === -1 || end < start) return null;
  try {
    const result = dreamPlanSchema.safeParse(JSON.parse(reply.slice(start, end + 1)));
    return result.success ? result.data : null;
  } catch (error) {
    logger.warn({ error }, "Memory dream reply is not JSON");
    return null;
  }
}

async function markTidied(botId: string, at: Date): Promise<void> {
  await db.update(bots).set({ memoryTidiedAt: at }).where(eq(bots.id, botId));
}

export async function dreamBotMemories(
  botId: string,
  sideCaller: SideCaller,
  options: { force?: boolean; now?: Date } = {},
): Promise<MemoryDreamResult> {
  const now = options.now ?? new Date();
  const bot = await db.query.bots.findFirst({
    where: eq(bots.id, botId),
    columns: { id: true, name: true, modelId: true, memoryEnabled: true, memoryTidiedAt: true },
  });
  if (!bot?.memoryEnabled) return { changed: 0, paths: [], skippedReason: "Memory is disabled" };

  if (!options.force && bot.memoryTidiedAt) {
    const latest = latestBotPageUpdate(bot.id);
    if (!latest || latest <= bot.memoryTidiedAt) {
      return { changed: 0, paths: [], skippedReason: "No changes since last dream" };
    }
  }

  const pages = listVisibleBotPages(bot.id).filter((p) => p.content.trim().length > 0);
  if (pages.length === 0) {
    await markTidied(bot.id, now);
    return { changed: 0, paths: [], skippedReason: "No memory pages to consolidate" };
  }

  const revisionsBefore = new Map(pages.map((p) => [p.path, p.revision]));
  const lengthsBefore = new Map(pages.map((p) => [p.path, p.content.length]));

  const reply = await sideCaller.complete({
    role: "memory_capture",
    ...(bot.modelId ? { botModelId: bot.modelId } : {}),
    system: buildDreamPrompt(
      bot.name,
      await ownerDisplayName(),
      pages,
      now.toISOString().slice(0, 10),
    ),
    user: "Consolidate now.",
    timeoutMs: TIDY_TIMEOUT_MS,
    label: "Memory dream",
    botId: bot.id,
  });
  if (reply === undefined) return { changed: 0, paths: [], skippedReason: "No model response" };

  const plan = parseDreamPlan(reply);
  if (!plan) {
    logger.warn({ botId: bot.id }, "Memory dream output unparseable");
    return { changed: 0, paths: [], skippedReason: "Unparseable plan" };
  }

  const changedPaths: string[] = [];
  for (const update of plan.updates) {
    if (update.action === "delete") {
      if (update.path === USER_MD_PATH || update.path === MEMORY_MD_PATH) continue;
      const removed = softDeleteMemoryPage({
        botId: bot.id,
        path: update.path,
        source: "dream",
        reason: update.reason ?? "Dream consolidation removed stale topic",
      });
      if (removed) changedPaths.push(removed.path);
      continue;
    }
    const nextContent = update.content?.trim() ?? "";
    if (!nextContent) continue;
    const prevLen = lengthsBefore.get(update.path) ?? 0;
    if (prevLen >= 200 && nextContent.length < prevLen * 0.4) {
      logger.warn(
        { botId: bot.id, path: update.path },
        "Dream wanted to drop >60% of a page; skipped",
      );
      continue;
    }
    const res = upsertMemoryPage({
      botId: bot.id,
      path: update.path,
      content: nextContent,
      summary: update.summary,
      source: "dream",
      reason: update.reason ?? "Dream consolidation",
      expectedRevision: revisionsBefore.get(update.path),
    });
    if (res.status === "saved") changedPaths.push(res.page.path);
  }

  await markTidied(bot.id, new Date());
  logger.info({ botId: bot.id, changed: changedPaths.length }, "Memory dream complete");
  return { changed: changedPaths.length, paths: changedPaths };
}

export async function tidyAllMemories(now: Date = new Date()): Promise<void> {
  const sideCaller = app().sideCaller;
  if (!sideCaller) return;
  const enabled = await db.select({ id: bots.id }).from(bots).where(eq(bots.memoryEnabled, true));
  for (const bot of enabled) {
    try {
      await dreamBotMemories(bot.id, sideCaller, { now });
    } catch (error) {
      logger.warn({ error, botId: bot.id }, "Memory dream failed for a bot");
    }
  }
}

export function registerMemoryTidyJob(): void {
  registerJobHandler(MEMORY_TIDY_JOB, async () => {
    await tidyAllMemories();
  });
}

export function scheduleMemoryTidy(): Promise<unknown> {
  return scheduleJob(MEMORY_TIDY_JOB, null, MEMORY_TIDY_CRON, { timezone: "Asia/Kolkata" });
}
