import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import {
  MEMORY_PAGE_LIMITS,
  type MemoryPageEntry,
  type MemorySearchHit,
  type MemorySnapshot,
} from "@tiny-agents/agent";
import {
  bots,
  db,
  memories,
  memoryPages,
  memoryRevisions,
  sqliteConnection,
  type MemoryPageRow,
  type MemoryRevisionRow,
} from "../../db";
import type {
  MemoryPageRecord,
  MemoryPageScope,
  MemoryRevisionRecord,
  MemoryRevisionSource,
} from "../../../shared/api/memories";
import { redactMemorySecrets } from "./memories.redact";

const OWNER_SCOPE_KEY = "owner";
export const USER_MD_PATH = "USER.md";
export const MEMORY_MD_PATH = "MEMORY.md";

const SHARED_TOPIC_RE = /^shared\/([a-z0-9][a-z0-9-]{0,62})\.md$/;
const BOT_TOPIC_RE = /^topics\/([a-z0-9][a-z0-9-]{0,62})\.md$/;

interface ResolvedPath {
  scope: MemoryPageScope;
  path: string;
  charLimit: number;
  isCore: boolean;
}

function resolveMemoryPath(raw: string): ResolvedPath | null {
  const trimmed = raw.trim().replace(/^\/+/, "");
  if (trimmed === USER_MD_PATH || trimmed.toLowerCase() === "user.md") {
    return {
      scope: "owner",
      path: USER_MD_PATH,
      charLimit: MEMORY_PAGE_LIMITS.userMd,
      isCore: true,
    };
  }
  if (trimmed === MEMORY_MD_PATH || trimmed.toLowerCase() === "memory.md") {
    return {
      scope: "bot",
      path: MEMORY_MD_PATH,
      charLimit: MEMORY_PAGE_LIMITS.memoryMd,
      isCore: true,
    };
  }
  const lower = trimmed.toLowerCase();
  const sharedMatch = SHARED_TOPIC_RE.exec(lower);
  if (sharedMatch) {
    return {
      scope: "owner",
      path: `shared/${sharedMatch[1]}.md`,
      charLimit: MEMORY_PAGE_LIMITS.topicMd,
      isCore: false,
    };
  }
  const botTopicMatch = BOT_TOPIC_RE.exec(lower);
  if (botTopicMatch) {
    return {
      scope: "bot",
      path: `topics/${botTopicMatch[1]}.md`,
      charLimit: MEMORY_PAGE_LIMITS.topicMd,
      isCore: false,
    };
  }
  return null;
}

export function charLimitForPath(path: string): number {
  return resolveMemoryPath(path)?.charLimit ?? MEMORY_PAGE_LIMITS.topicMd;
}

function deriveSummary(content: string, explicit?: string): string {
  const clean = (explicit ?? "").trim().replace(/\s+/g, " ");
  if (clean) return clean.slice(0, MEMORY_PAGE_LIMITS.summaryMax);
  for (const rawLine of content.split("\n")) {
    const line = rawLine
      .trim()
      .replace(/^#+\s*/, "")
      .replace(/^[-*]\s+/, "")
      .trim();
    if (line) return line.slice(0, MEMORY_PAGE_LIMITS.summaryMax);
  }
  return "";
}

export function toPageRecord(row: MemoryPageRow): MemoryPageRecord {
  const limit = charLimitForPath(row.path);
  return {
    id: row.id,
    scope: row.scope === "owner" ? "owner" : "bot",
    botId: row.botId,
    path: row.path,
    summary: row.summary,
    content: row.content,
    revision: row.revision,
    lastSource: row.lastSource as MemoryRevisionSource,
    charCount: row.content.length,
    charLimit: limit,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toRevisionRecord(row: MemoryRevisionRow): MemoryRevisionRecord {
  return {
    id: row.id,
    pageId: row.pageId,
    revision: row.revision,
    source: row.source as MemoryRevisionSource,
    reason: row.reason,
    previousContent: row.previousContent,
    content: row.content,
    previousSummary: row.previousSummary,
    summary: row.summary,
    createdAt: row.createdAt.toISOString(),
  };
}

function toPageEntry(row: MemoryPageRow, conversationId?: string): MemoryPageEntry {
  const isLocalSource = row.lastSource === "tool" || row.lastSource === "capture";
  return {
    path: row.path,
    scope: row.scope === "owner" ? "owner" : "bot",
    summary: row.summary,
    content: row.content,
    revision: row.revision,
    charLimit: charLimitForPath(row.path),
    updatedAt: row.updatedAt.toISOString(),
    learnedHere:
      conversationId !== undefined && isLocalSource && row.lastConversationId === conversationId,
  };
}

function seedBotMemoryFromLegacy(botId: string): void {
  const existing = db
    .select({ id: memoryPages.id })
    .from(memoryPages)
    .where(and(eq(memoryPages.scopeKey, botId), eq(memoryPages.path, MEMORY_MD_PATH)))
    .get();
  if (existing) return;

  const legacyRows = db
    .select({ text: memories.text, until: memories.until })
    .from(memories)
    .where(and(eq(memories.botId, botId), eq(memories.status, "active")))
    .orderBy(asc(memories.createdAt))
    .all()
    .filter((row) => row.until === null || row.until.getTime() > Date.now());
  if (legacyRows.length === 0) return;

  const lines: string[] = [];
  let size = 0;
  for (const row of legacyRows) {
    const line = row.until
      ? `- ${row.text} (until ${row.until.toISOString().slice(0, 10)})`
      : `- ${row.text}`;
    if (size + line.length + 1 > MEMORY_PAGE_LIMITS.memoryMd && lines.length > 0) break;
    lines.push(line);
    size += line.length + 1;
  }
  const content = redactMemorySecrets(lines.join("\n")).text;
  if (!content) return;

  db.transaction((tx) => {
    const already = tx
      .select({ id: memoryPages.id })
      .from(memoryPages)
      .where(and(eq(memoryPages.scopeKey, botId), eq(memoryPages.path, MEMORY_MD_PATH)))
      .get();
    if (already) return;
    const page = tx
      .insert(memoryPages)
      .values({
        scope: "bot",
        scopeKey: botId,
        botId,
        path: MEMORY_MD_PATH,
        summary: "",
        content,
        revision: 1,
        lastSource: "migration",
      })
      .returning()
      .get();
    tx.insert(memoryRevisions)
      .values({
        pageId: page.id,
        revision: 1,
        source: "migration",
        reason: "Migrated from legacy memories",
        previousContent: "",
        content,
        previousSummary: "",
        summary: "",
      })
      .run();
  });
}

export interface UpsertPageInput {
  botId?: string | null;
  path: string;
  content: string;
  summary?: string;
  source: MemoryRevisionSource;
  reason?: string;
  expectedRevision?: number;
  conversationId?: string | null;
}

export type UpsertPageResult =
  | { status: "invalid_path"; message: string }
  | { status: "over_budget"; path: string; charCount: number; charLimit: number }
  | { status: "conflict"; currentRevision: number }
  | { status: "saved"; page: MemoryPageRow; redacted: boolean };

export function upsertMemoryPage(input: UpsertPageInput): UpsertPageResult {
  const resolved = resolveMemoryPath(input.path);
  if (!resolved) {
    return {
      status: "invalid_path",
      message:
        "Invalid path. Use USER.md, MEMORY.md, shared/<kebab-slug>.md, or topics/<kebab-slug>.md.",
    };
  }
  if (resolved.scope === "bot" && !input.botId) {
    return { status: "invalid_path", message: "botId is required for bot memory pages." };
  }

  const scopeKey = resolved.scope === "owner" ? OWNER_SCOPE_KEY : input.botId!;
  const botId = resolved.scope === "owner" ? null : input.botId!;
  const scrubbed = redactMemorySecrets(input.content.trim());
  const content = scrubbed.text;
  if (content.length > resolved.charLimit) {
    return {
      status: "over_budget",
      path: resolved.path,
      charCount: content.length,
      charLimit: resolved.charLimit,
    };
  }
  const summary = resolved.isCore ? "" : deriveSummary(content, input.summary);
  const reason = (input.reason ?? "").trim().slice(0, 160);

  return db.transaction((tx) => {
    const existing = tx
      .select()
      .from(memoryPages)
      .where(and(eq(memoryPages.scopeKey, scopeKey), eq(memoryPages.path, resolved.path)))
      .get();

    if (
      input.expectedRevision !== undefined &&
      existing &&
      existing.revision !== input.expectedRevision
    ) {
      return { status: "conflict", currentRevision: existing.revision } as const;
    }

    const now = new Date();
    if (!existing) {
      const page = tx
        .insert(memoryPages)
        .values({
          scope: resolved.scope,
          scopeKey,
          botId,
          path: resolved.path,
          summary,
          content,
          revision: 1,
          lastSource: input.source,
          lastConversationId: input.conversationId ?? null,
          deletedAt: null,
        })
        .returning()
        .get();
      tx.insert(memoryRevisions)
        .values({
          pageId: page.id,
          revision: 1,
          source: input.source,
          reason: reason || `Created ${resolved.path}`,
          previousContent: "",
          content,
          previousSummary: "",
          summary,
          conversationId: input.conversationId ?? null,
        })
        .run();
      return { status: "saved", page, redacted: scrubbed.redacted } as const;
    }

    if (
      existing.deletedAt === null &&
      existing.content === content &&
      existing.summary === summary
    ) {
      return { status: "saved", page: existing, redacted: scrubbed.redacted } as const;
    }

    const nextRevision = existing.revision + 1;
    const page = tx
      .update(memoryPages)
      .set({
        summary,
        content,
        revision: nextRevision,
        lastSource: input.source,
        lastConversationId: input.conversationId ?? null,
        deletedAt: null,
        updatedAt: now,
      })
      .where(eq(memoryPages.id, existing.id))
      .returning()
      .get();
    tx.insert(memoryRevisions)
      .values({
        pageId: page.id,
        revision: nextRevision,
        source: input.source,
        reason: reason || `Updated ${resolved.path}`,
        previousContent: existing.deletedAt ? "" : existing.content,
        content,
        previousSummary: existing.deletedAt ? "" : existing.summary,
        summary,
        conversationId: input.conversationId ?? null,
      })
      .run();
    return { status: "saved", page, redacted: scrubbed.redacted } as const;
  });
}

export function softDeleteMemoryPage(input: {
  id?: string;
  botId?: string | null;
  path?: string;
  source: MemoryRevisionSource;
  reason?: string;
  conversationId?: string | null;
}): MemoryPageRow | null {
  return db.transaction((tx) => {
    let existing: MemoryPageRow | undefined;
    if (input.id) {
      existing = tx.select().from(memoryPages).where(eq(memoryPages.id, input.id)).get();
    } else if (input.path) {
      const resolved = resolveMemoryPath(input.path);
      if (!resolved) return null;
      const scopeKey = resolved.scope === "owner" ? OWNER_SCOPE_KEY : input.botId;
      if (!scopeKey) return null;
      existing = tx
        .select()
        .from(memoryPages)
        .where(and(eq(memoryPages.scopeKey, scopeKey), eq(memoryPages.path, resolved.path)))
        .get();
    }
    if (!existing || existing.deletedAt !== null) return null;

    const now = new Date();
    const nextRevision = existing.revision + 1;
    const isCore = existing.path === USER_MD_PATH || existing.path === MEMORY_MD_PATH;
    const page = tx
      .update(memoryPages)
      .set({
        content: "",
        summary: "",
        revision: nextRevision,
        lastSource: input.source,
        lastConversationId: input.conversationId ?? null,
        deletedAt: isCore ? null : now,
        updatedAt: now,
      })
      .where(eq(memoryPages.id, existing.id))
      .returning()
      .get();
    tx.insert(memoryRevisions)
      .values({
        pageId: page.id,
        revision: nextRevision,
        source: input.source,
        reason:
          (input.reason ?? "").trim() ||
          (isCore ? `Cleared ${existing.path}` : `Deleted ${existing.path}`),
        previousContent: existing.content,
        content: "",
        previousSummary: existing.summary,
        summary: "",
        conversationId: input.conversationId ?? null,
      })
      .run();
    return page;
  });
}

export function undoMemoryPage(pageId: string): MemoryPageRow {
  return db.transaction((tx) => {
    const page = tx.select().from(memoryPages).where(eq(memoryPages.id, pageId)).get();
    if (!page) throw Boom.notFound("Memory page not found");
    const latest = tx
      .select()
      .from(memoryRevisions)
      .where(eq(memoryRevisions.pageId, pageId))
      .orderBy(desc(memoryRevisions.revision))
      .limit(1)
      .get();
    if (!latest) throw Boom.badRequest("No revision history to undo");

    const nextRevision = page.revision + 1;
    const now = new Date();
    const updated = tx
      .update(memoryPages)
      .set({
        content: latest.previousContent,
        summary: latest.previousSummary,
        revision: nextRevision,
        lastSource: "undo",
        lastConversationId: null,
        deletedAt: null,
        updatedAt: now,
      })
      .where(eq(memoryPages.id, pageId))
      .returning()
      .get();
    tx.insert(memoryRevisions)
      .values({
        pageId: page.id,
        revision: nextRevision,
        source: "undo",
        reason: `Reverted revision ${latest.revision}`,
        previousContent: page.content,
        content: latest.previousContent,
        previousSummary: page.summary,
        summary: latest.previousSummary,
      })
      .run();
    return updated;
  });
}

export function listPageRevisions(pageId: string, limit = 30): MemoryRevisionRow[] {
  const exists = db
    .select({ id: memoryPages.id })
    .from(memoryPages)
    .where(eq(memoryPages.id, pageId))
    .get();
  if (!exists) throw Boom.notFound("Memory page not found");
  return db
    .select()
    .from(memoryRevisions)
    .where(eq(memoryRevisions.pageId, pageId))
    .orderBy(desc(memoryRevisions.revision))
    .limit(limit)
    .all();
}

export function listVisibleBotPages(botId: string): MemoryPageRow[] {
  seedBotMemoryFromLegacy(botId);
  return db
    .select()
    .from(memoryPages)
    .where(
      and(
        isNull(memoryPages.deletedAt),
        or(eq(memoryPages.scopeKey, OWNER_SCOPE_KEY), eq(memoryPages.scopeKey, botId)),
      ),
    )
    .orderBy(asc(memoryPages.scope), asc(memoryPages.path))
    .all();
}

export function getBotMemorySnapshot(botId: string, conversationId?: string): MemorySnapshot {
  const rows = listVisibleBotPages(botId);
  const ownerCoreRow = rows.find((r) => r.scope === "owner" && r.path === USER_MD_PATH) ?? null;
  const botCoreRow = rows.find((r) => r.scope === "bot" && r.path === MEMORY_MD_PATH) ?? null;
  const topicRows = rows.filter(
    (r) => r.path !== USER_MD_PATH && r.path !== MEMORY_MD_PATH && r.content.trim().length > 0,
  );
  return {
    ownerCore: ownerCoreRow ? toPageEntry(ownerCoreRow, conversationId) : null,
    botCore: botCoreRow ? toPageEntry(botCoreRow, conversationId) : null,
    topics: topicRows.map((r) => toPageEntry(r, conversationId)),
  };
}

export function readBotMemoryPage(botId: string, rawPath: string): MemoryPageEntry | null {
  seedBotMemoryFromLegacy(botId);
  const resolved = resolveMemoryPath(rawPath);
  if (!resolved) return null;
  const scopeKey = resolved.scope === "owner" ? OWNER_SCOPE_KEY : botId;
  const row = db
    .select()
    .from(memoryPages)
    .where(
      and(
        eq(memoryPages.scopeKey, scopeKey),
        eq(memoryPages.path, resolved.path),
        isNull(memoryPages.deletedAt),
      ),
    )
    .get();
  return row ? toPageEntry(row) : null;
}

const STOP_WORDS: ReadonlySet<string> = new Set(
  "a an and are as at be by for from in is it me my of on or that the this to was with".split(" "),
);

function ftsQueryFor(raw: string): string | null {
  const terms = [
    ...new Set(
      (raw.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) ?? []).filter(
        (t) => !STOP_WORDS.has(t) && t.length >= 2,
      ),
    ),
  ];
  if (terms.length === 0) return null;
  return terms
    .slice(0, 10)
    .map((term) => `"${term.replace(/"/g, '""')}"*`)
    .join(" OR ");
}

export function searchBotMemoryPages(botId: string, query: string): MemorySearchHit[] | null {
  seedBotMemoryFromLegacy(botId);
  const match = ftsQueryFor(query);
  if (!match) return null;
  const sqlite = sqliteConnection(db);
  const rows = sqlite
    .prepare(
      `SELECT p.path, p.scope, p.summary, p.content, p.updated_at,
              snippet(memory_pages_fts, 2, '[', ']', '…', 24) AS excerpt
       FROM memory_pages_fts
       JOIN memory_pages p ON p.rowid = memory_pages_fts.rowid
       WHERE memory_pages_fts MATCH ?
         AND p.deleted_at IS NULL
         AND (p.scope_key = ? OR p.scope_key = ?)
       ORDER BY bm25(memory_pages_fts)
       LIMIT 8`,
    )
    .all(match, OWNER_SCOPE_KEY, botId) as Array<{
    path: string;
    scope: string;
    summary: string;
    content: string;
    updated_at: number;
    excerpt: string | null;
  }>;

  return rows.map((row) => ({
    path: row.path,
    scope: row.scope === "owner" ? "owner" : "bot",
    summary: row.summary,
    excerpt: (row.excerpt || row.content.slice(0, 280)).trim(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }));
}

export function listAllMemoryPages(): {
  ownerPages: MemoryPageRecord[];
  botPages: Record<string, MemoryPageRecord[]>;
} {
  const allBots = db
    .select({ id: bots.id })
    .from(bots)
    .orderBy(asc(bots.createdAt), asc(bots.name), asc(bots.id))
    .all();
  for (const bot of allBots) seedBotMemoryFromLegacy(bot.id);

  const rows = db
    .select()
    .from(memoryPages)
    .where(isNull(memoryPages.deletedAt))
    .orderBy(asc(memoryPages.path))
    .all();

  const ownerPages: MemoryPageRecord[] = [];
  const botPages: Record<string, MemoryPageRecord[]> = {};
  for (const bot of allBots) botPages[bot.id] = [];

  for (const row of rows) {
    const record = toPageRecord(row);
    if (record.scope === "owner") {
      ownerPages.push(record);
    } else if (record.botId) {
      (botPages[record.botId] ??= []).push(record);
    }
  }
  return { ownerPages, botPages };
}

export function exportAllMemoryMarkdown(): { markdown: string; pageCount: number } {
  const { ownerPages, botPages } = listAllMemoryPages();
  const botNames = new Map(
    db
      .select({ id: bots.id, name: bots.name })
      .from(bots)
      .all()
      .map((b) => [b.id, b.name]),
  );
  const sections: string[] = [];
  let count = 0;

  for (const page of ownerPages) {
    if (!page.content.trim()) continue;
    count += 1;
    sections.push(`# ${page.path}\n\n${page.content.trim()}`);
  }

  for (const [botId, pages] of Object.entries(botPages)) {
    const nonEmpty = pages.filter((p) => p.content.trim().length > 0);
    if (nonEmpty.length === 0) continue;
    const name = botNames.get(botId) ?? botId;
    const body = nonEmpty
      .map((p) => {
        count += 1;
        return `## ${p.path}\n\n${p.content.trim()}`;
      })
      .join("\n\n");
    sections.push(`# Bot: ${name}\n\n${body}`);
  }

  return { markdown: sections.join("\n\n---\n\n"), pageCount: count };
}

export function latestBotPageUpdate(botId: string): Date | null {
  const row = db
    .select({ latest: sql<number | null>`max(${memoryPages.updatedAt})` })
    .from(memoryPages)
    .where(or(eq(memoryPages.scopeKey, OWNER_SCOPE_KEY), eq(memoryPages.scopeKey, botId)))
    .get();
  return row?.latest ? new Date(row.latest) : null;
}
