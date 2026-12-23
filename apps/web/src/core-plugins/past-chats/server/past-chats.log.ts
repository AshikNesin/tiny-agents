import { and, eq, inArray, sql } from "drizzle-orm";
import { stripAttachmentNotes, type ChatMessage, type PastChatHit } from "@tiny-agents/agent";
import { chatLog, db } from "../../../server/db";

const CHAT_LOG_MESSAGE_CHAR_CAP = 8_000;
const CHAT_LOG_MAX_HITS = 5;
const SNIPPET_OVER_CHARS = 800;
const MAX_TERMS = 12;

export interface LoggedMessage {
  messageId: string;
  role: "user" | "assistant";
  text: string;
  createdAt: number;
}

type SourceMessage = Pick<
  ChatMessage,
  "id" | "role" | "text" | "status" | "createdAt" | "peer" | "author"
>;

export function loggableMessages(messages: readonly SourceMessage[]): LoggedMessage[] {
  const kept: LoggedMessage[] = [];
  let ownerExchange = false;
  for (const m of messages) {
    if (m.role === "user") ownerExchange = !m.peer && !m.author;
    if (!ownerExchange || m.role === "marker") continue;
    if (m.role === "assistant" && m.status !== "done" && m.status !== "stopped") continue;
    const text = (m.role === "user" ? stripAttachmentNotes(m.text) : m.text).trim();
    if (!text) continue;
    kept.push({
      messageId: m.id,
      role: m.role,
      text: text.slice(0, CHAT_LOG_MESSAGE_CHAR_CAP),
      createdAt: m.createdAt,
    });
  }
  return kept;
}

export function syncConversation(
  botId: string,
  conversationId: string,
  messages: readonly SourceMessage[],
): { inserted: number; deleted: number } {
  const source = loggableMessages(messages);
  return db.transaction((tx) => {
    const copied = new Set(
      tx
        .select({ messageId: chatLog.messageId })
        .from(chatLog)
        .where(eq(chatLog.conversationId, conversationId))
        .all()
        .map((row) => row.messageId),
    );
    const missing = source.filter((m) => !copied.has(m.messageId));
    const shown = new Set(source.map((m) => m.messageId));
    const extra = [...copied].filter((id) => !shown.has(id));
    for (let i = 0; i < missing.length; i += 100) {
      tx.insert(chatLog)
        .values(missing.slice(i, i + 100).map((m) => ({ botId, conversationId, ...m })))
        .run();
    }
    for (let i = 0; i < extra.length; i += 100) {
      tx.delete(chatLog)
        .where(
          and(
            eq(chatLog.conversationId, conversationId),
            inArray(chatLog.messageId, extra.slice(i, i + 100)),
          ),
        )
        .run();
    }
    return { inserted: missing.length, deleted: extra.length };
  });
}

const SEARCHABLE = sql`(
  ${chatLog.conversationId} IN (SELECT conversation_id FROM bot_chats WHERE bot_id = ${chatLog.botId})
  OR ${chatLog.conversationId} = (SELECT conversation_id FROM bots WHERE id = ${chatLog.botId})
)`;

export function pruneChatLog(): number {
  return db.run(sql`DELETE FROM ${chatLog} WHERE NOT ${SEARCHABLE}`).changes;
}

const STOP_WORDS: ReadonlySet<string> = new Set(
  "a about an and are as at be by did do for from had has have how i in is it me my of on or our that the this to was we were what when where which who with you your".split(
    " ",
  ),
);

export function ftsQuery(query: string): string | null {
  const terms = query
    .replace(/"/g, " ")
    .split(/\s+/)
    .map((term) => term.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter((term) => term.length > 1 && !STOP_WORDS.has(term.toLowerCase()));
  const distinct = [...new Set(terms.map((term) => term.toLowerCase()))].slice(0, MAX_TERMS);
  return distinct.length > 0 ? distinct.map((term) => `"${term}"`).join(" OR ") : null;
}

interface HitRow {
  id: number;
  conversationId: string;
  messageId: string;
  role: "user" | "assistant";
  text: string;
  snippet: string;
  createdAt: number;
  title: string | null;
  current: number;
}

interface NeighbourRow {
  messageId: string;
  role: "user" | "assistant";
  text: string;
}

function neighbour(hit: HitRow, side: "before" | "after"): NeighbourRow | undefined {
  const at = sql`(${chatLog.createdAt}, ${chatLog.id})`;
  const here = sql`(${hit.createdAt}, ${hit.id})`;
  return db.get<NeighbourRow>(
    side === "before"
      ? sql`SELECT ${chatLog.messageId} AS messageId, role, text FROM ${chatLog} WHERE ${chatLog.conversationId} = ${hit.conversationId} AND ${at} < ${here} ORDER BY ${chatLog.createdAt} DESC, ${chatLog.id} DESC LIMIT 1`
      : sql`SELECT ${chatLog.messageId} AS messageId, role, text FROM ${chatLog} WHERE ${chatLog.conversationId} = ${hit.conversationId} AND ${at} > ${here} ORDER BY ${chatLog.createdAt} ASC, ${chatLog.id} ASC LIMIT 1`,
  );
}

export interface ChatLogSearch {
  query: string;
  since?: Date;
  until?: Date;
}

export function searchChatLog(botId: string, input: ChatLogSearch): PastChatHit[] | null {
  const match = ftsQuery(input.query);
  if (match === null) return null;
  const rows = db.all<HitRow>(sql`
    SELECT ${chatLog.id} AS id, ${chatLog.conversationId} AS conversationId,
      ${chatLog.messageId} AS messageId, ${chatLog.role} AS role, ${chatLog.text} AS text,
      snippet(chat_log_fts, 0, '', '', '…', 64) AS snippet, ${chatLog.createdAt} AS createdAt,
      (SELECT title FROM bot_chats WHERE conversation_id = ${chatLog.conversationId}) AS title,
      ${chatLog.conversationId} = (SELECT conversation_id FROM bots WHERE id = ${botId}) AS current
    FROM chat_log_fts JOIN ${chatLog} ON ${chatLog.id} = chat_log_fts.rowid
    WHERE chat_log_fts MATCH ${match} AND ${chatLog.botId} = ${botId} AND ${SEARCHABLE}
      AND ${chatLog.createdAt} >= ${input.since?.getTime() ?? 0}
      AND ${chatLog.createdAt} <= ${input.until?.getTime() ?? Number.MAX_SAFE_INTEGER}
    ORDER BY bm25(chat_log_fts), ${chatLog.createdAt} DESC
    LIMIT ${CHAT_LOG_MAX_HITS * 3}
  `);
  const shown = new Set<string>();
  const hits: PastChatHit[] = [];
  for (const row of rows) {
    if (shown.has(row.messageId)) continue;
    const before = neighbour(row, "before");
    const after = neighbour(row, "after");
    for (const line of [before, row, after]) if (line) shown.add(line.messageId);
    hits.push({
      chat: row.current ? "This chat" : (row.title ?? "Untitled chat"),
      date: new Date(row.createdAt).toISOString().slice(0, 10),
      lines: [
        ...(before ? [{ role: before.role, text: before.text }] : []),
        {
          role: row.role,
          text: row.text.length > SNIPPET_OVER_CHARS ? row.snippet : row.text,
          match: true as const,
        },
        ...(after ? [{ role: after.role, text: after.text }] : []),
      ],
    });
    if (hits.length === CHAT_LOG_MAX_HITS) break;
  }
  return hits;
}
