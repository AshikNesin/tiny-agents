import { Boom } from "@groot/core/errors";
import { MEMORY_PAGE_LIMITS } from "@tiny-agents/agent";
import { app } from "../../../server/app-root";
import { requireBot } from "../../../server/api/bots/bots.identity";
import type { SaveMemoryPageDTO } from "./memories.schema";
import type {
  MemoryDreamResult,
  MemoryExportResponse,
  MemoryPageRevisionsResponse,
  MemoryPageSaveResult,
  MemoryPagesResponse,
} from "../contract";
import {
  exportAllMemoryMarkdown,
  listAllMemoryPages,
  listPageRevisions,
  softDeleteMemoryPage,
  toPageRecord,
  toRevisionRecord,
  undoMemoryPage,
  upsertMemoryPage,
} from "./memories.pages";
import { dreamBotMemories } from "./memories.tidy";

export async function listPages(): Promise<MemoryPagesResponse> {
  const { ownerPages, botPages } = listAllMemoryPages();
  return { ownerPages, botPages, limits: MEMORY_PAGE_LIMITS };
}

export async function savePage(data: SaveMemoryPageDTO): Promise<MemoryPageSaveResult> {
  let botId: string | null = null;
  if (data.scope === "bot") {
    if (!data.botId) throw Boom.badRequest("botId is required for bot memory pages");
    botId = await requireBot(data.botId);
  }
  const result = upsertMemoryPage({
    botId,
    path: data.path,
    content: data.content,
    summary: data.summary,
    source: "user",
    reason: data.reason ?? "Edited in Memory",
    expectedRevision: data.expectedRevision,
  });
  if (result.status === "invalid_path") throw Boom.badRequest(result.message);
  if (result.status === "over_budget") {
    throw Boom.badRequest(
      `${result.path} exceeds its ${result.charLimit}-character limit (${result.charCount} chars).`,
    );
  }
  if (result.status === "conflict") {
    throw Boom.conflict(
      `This page was updated to revision ${result.currentRevision} while you were editing. Reload to see the latest version.`,
    );
  }
  return { page: toPageRecord(result.page), redacted: result.redacted };
}

export async function deletePage(id: string): Promise<{ deleted: true }> {
  const removed = softDeleteMemoryPage({ id, source: "user", reason: "Deleted in Memory" });
  if (!removed) throw Boom.notFound("Memory page not found");
  return { deleted: true };
}

export async function pageRevisions(id: string): Promise<MemoryPageRevisionsResponse> {
  return { revisions: listPageRevisions(id).map(toRevisionRecord) };
}

export async function undoPage(id: string): Promise<MemoryPageSaveResult> {
  const page = undoMemoryPage(id);
  return { page: toPageRecord(page), redacted: false };
}

export async function dreamBot(id: string): Promise<MemoryDreamResult> {
  const botId = await requireBot(id);
  const sideCaller = app().sideCaller;
  if (!sideCaller) {
    return { changed: 0, paths: [], skippedReason: "No model configured for memory consolidation" };
  }
  return dreamBotMemories(botId, sideCaller, { force: true });
}

export async function exportAll(): Promise<MemoryExportResponse> {
  const { markdown, pageCount } = exportAllMemoryMarkdown();
  return { markdown, pageCount, exportedAt: new Date().toISOString() };
}
