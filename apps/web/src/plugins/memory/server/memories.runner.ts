import { eq } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import { stripAttachmentNotes } from "@tiny-agents/agent";
import {
  buildCapturePrompt,
  createMemoryCapture,
  MEMORY_CAPTURE_CHAR_CAP,
  MEMORY_TRIVIAL_BYTES,
  parseCaptureOps,
  type MemoryCapture,
} from "./memories.capture";
import {
  listVisibleBotPages,
  MEMORY_MD_PATH,
  softDeleteMemoryPage,
  upsertMemoryPage,
  USER_MD_PATH,
} from "./memories.pages";
import { bots, db } from "../../../server/db";
import { chatOwner } from "../../../server/api/bots/bots.owner";
import { ownerDisplayName } from "../../../server/api/people/people.service";
import type { SideCaller } from "../../../server/api/bots/side-call";

const CAPTURE_TIMEOUT_MS = 60_000;
const ASSISTANT_CONTEXT_CHARS = 500;

interface CaptureWindow {
  lines: string[];
  turns: number;
  ownerBytes: number;
  through: Date | null;
}

interface CaptureMessage {
  role: string;
  text: string;
  createdAt: number;
  peer?: unknown;
  author?: unknown;
  status?: string;
}

export function captureWindow(
  messages: ReadonlyArray<CaptureMessage>,
  watermark: Date | null,
  botName: string,
  ownerName?: string,
): CaptureWindow {
  const since = watermark ? watermark.getTime() : 0;
  const entries: { line: string; at: number; ownerBytes?: number }[] = [];
  let latestOwnerAt = since;
  let ownerExchange = false;
  for (const m of messages) {
    if (m.role === "user") ownerExchange = !m.peer && !m.author;
    if (!ownerExchange) continue;
    if (m.createdAt <= since) continue;
    const text = (m.role === "user" ? stripAttachmentNotes(m.text) : m.text).trim();
    if (!text) continue;
    if (m.role === "user") {
      entries.push({
        line: `${ownerName ?? "Owner"}: ${text}`,
        at: m.createdAt,
        ownerBytes: Buffer.byteLength(text, "utf8"),
      });
      latestOwnerAt = Math.max(latestOwnerAt, m.createdAt);
    } else if (m.role === "assistant" && m.status !== "error") {
      entries.push({
        line: `${botName}: ${text.slice(0, ASSISTANT_CONTEXT_CHARS)}`,
        at: m.createdAt,
      });
    }
  }
  const owned = entries.some((entry) => entry.ownerBytes !== undefined);
  const kept: typeof entries = [];
  let size = 0;
  let capped = false;
  for (const entry of entries) {
    size += entry.line.length + 1;
    if (size > MEMORY_CAPTURE_CHAR_CAP && kept.length > 0) {
      capped = true;
      break;
    }
    kept.push(entry);
  }
  const owner = kept.filter((entry) => entry.ownerBytes !== undefined);
  return {
    lines: kept.map((entry) => entry.line),
    turns: owner.length,
    ownerBytes: owner.reduce((sum, entry) => sum + (entry.ownerBytes ?? 0), 0),
    through: owned ? new Date(capped ? kept[kept.length - 1].at : latestOwnerAt) : null,
  };
}

export interface CaptureDeps {
  sideCaller: SideCaller | undefined;
  readTranscript: (conversationId: number) => Promise<ReadonlyArray<CaptureMessage>>;
}

export async function captureConversation(
  conversationId: number,
  deps: CaptureDeps,
): Promise<void> {
  try {
    if (!deps.sideCaller) return;
    const owner = await chatOwner(conversationId);
    if (!owner?.memoryEnabled) return;
    const bot = await db.query.bots.findFirst({
      where: eq(bots.id, owner.id),
      columns: {
        id: true,
        name: true,
        modelId: true,
        memoryCapturedThrough: true,
      },
    });
    if (!bot) return;

    const messages = await deps.readTranscript(conversationId);
    const ownerName = await ownerDisplayName();
    const window = captureWindow(messages, bot.memoryCapturedThrough, bot.name, ownerName);
    if (!window.through) return;
    if (window.ownerBytes < MEMORY_TRIVIAL_BYTES) {
      await db
        .update(bots)
        .set({ memoryCapturedThrough: window.through })
        .where(eq(bots.id, bot.id));
      return;
    }

    const visiblePages = listVisibleBotPages(bot.id);
    const revisionsBefore = new Map(visiblePages.map((p) => [p.path, p.revision]));
    const userMd = visiblePages.find((p) => p.path === USER_MD_PATH)?.content ?? "";
    const memoryMd = visiblePages.find((p) => p.path === MEMORY_MD_PATH)?.content ?? "";
    const topicLines = visiblePages
      .filter((p) => p.path !== USER_MD_PATH && p.path !== MEMORY_MD_PATH && p.content.trim())
      .map((p) => `- ${p.path}${p.summary ? ` — ${p.summary}` : ""}`);

    const reply = await deps.sideCaller.complete({
      role: "memory_capture",
      ...(bot.modelId ? { botModelId: bot.modelId } : {}),
      system: buildCapturePrompt({
        botName: bot.name,
        ownerName,
        transcript: window.lines.join("\n"),
        userMd,
        memoryMd,
        topicIndex: topicLines.length > 0 ? topicLines.join("\n") : null,
        today: new Date().toISOString().slice(0, 10),
      }),
      user: "Extract now.",
      timeoutMs: CAPTURE_TIMEOUT_MS,
      label: "Memory capture",
      botId: bot.id,
      context: { conversationId },
    });
    if (reply === undefined) return;
    const ops = parseCaptureOps(reply);
    if (ops === null) {
      logger.warn({ conversationId }, "Memory capture output unparseable; window will retry");
      return;
    }
    let saved = 0;
    let skipped = 0;
    let conflicted = false;
    for (const op of ops) {
      if (op.action === "delete") {
        const removed = softDeleteMemoryPage({
          botId: bot.id,
          path: op.path,
          source: "capture",
          reason: op.reason ?? "Auto-capture removal",
          conversationId: String(conversationId),
        });
        if (removed) saved += 1;
        else skipped += 1;
        continue;
      }
      if (!op.content?.trim()) {
        skipped += 1;
        continue;
      }
      const expectedRevision = revisionsBefore.get(op.path);
      const res = upsertMemoryPage({
        botId: bot.id,
        path: op.path,
        content: op.content,
        summary: op.summary,
        source: "capture",
        reason: op.reason ?? "Auto-learned from chat",
        expectedRevision,
        conversationId: String(conversationId),
      });
      if (res.status === "saved") saved += 1;
      else {
        if (res.status === "conflict") conflicted = true;
        skipped += 1;
      }
    }
    if (conflicted && saved === 0) {
      logger.info({ conversationId, skipped }, "Memory capture hit revision conflict; will retry");
      return;
    }
    await db.update(bots).set({ memoryCapturedThrough: window.through }).where(eq(bots.id, bot.id));
    logger.info({ conversationId, saved, skipped }, "Memory capture complete");
  } catch (error) {
    logger.warn({ error, conversationId }, "Memory capture skipped after error");
  }
}

export function memoryCaptureStep(
  sideCaller: SideCaller | undefined,
  readTranscript: CaptureDeps["readTranscript"],
): MemoryCapture | undefined {
  if (!sideCaller) return undefined;
  return createMemoryCapture({
    captureNow: (conversationId) =>
      captureConversation(conversationId, { sideCaller, readTranscript }),
  });
}
