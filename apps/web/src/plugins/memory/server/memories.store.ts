import { conversationOwner, ownerOrNone } from "../../../server/api/bots/bots.owner";
import type { MemoryStore } from "@tiny-agents/agent";
import {
  charLimitForPath,
  getBotMemorySnapshot,
  listVisibleBotPages,
  readBotMemoryPage,
  searchBotMemoryPages,
  softDeleteMemoryPage,
  upsertMemoryPage,
} from "./memories.pages";

export function createMemoryStore(): MemoryStore {
  const writable = async (conversationId: number) => {
    const owner = await ownerOrNone(conversationId);
    return owner?.bot.memoryEnabled ? owner.bot : ("disabled" as const);
  };

  return {
    async snapshot(conversationId: number) {
      const owner = await conversationOwner(conversationId);
      if (!owner?.bot.memoryEnabled) return null;
      return getBotMemorySnapshot(owner.bot.id, String(conversationId));
    },

    async readPage(conversationId, path) {
      const bot = await writable(conversationId);
      if (typeof bot === "string") return { status: "disabled" };
      if (!path) {
        const rows = listVisibleBotPages(bot.id).filter((r) => r.content.trim().length > 0);
        return {
          status: "list",
          pages: rows.map((row) => ({
            path: row.path,
            scope: row.scope === "owner" ? "owner" : "bot",
            summary: row.summary,
            content: row.content,
            revision: row.revision,
            charLimit: charLimitForPath(row.path),
            updatedAt: row.updatedAt.toISOString(),
          })),
        };
      }
      const page = readBotMemoryPage(bot.id, path);
      return page ? { status: "page", page } : { status: "not_found", path };
    },

    async writePage(conversationId, input) {
      const bot = await writable(conversationId);
      if (typeof bot === "string") return { status: bot };
      const result = upsertMemoryPage({
        botId: bot.id,
        path: input.path,
        content: input.content,
        summary: input.summary,
        reason: input.reason,
        source: "tool",
        conversationId: String(conversationId),
      });
      if (result.status === "invalid_path") return result;
      if (result.status === "over_budget") return result;
      if (result.status === "conflict") {
        return {
          status: "invalid_path",
          message: "Page changed concurrently; retry after reading.",
        };
      }
      const row = result.page;
      return {
        status: "saved",
        redacted: result.redacted,
        page: {
          path: row.path,
          scope: row.scope === "owner" ? "owner" : "bot",
          summary: row.summary,
          content: row.content,
          revision: row.revision,
          charLimit: charLimitForPath(row.path),
          updatedAt: row.updatedAt.toISOString(),
          learnedHere: true,
        },
      };
    },

    async deletePage(conversationId, input) {
      const bot = await writable(conversationId);
      if (typeof bot === "string") return { status: "disabled" };
      const removed = softDeleteMemoryPage({
        botId: bot.id,
        path: input.path,
        source: "tool",
        reason: input.reason,
        conversationId: String(conversationId),
      });
      return removed
        ? { status: "deleted", path: removed.path }
        : { status: "not_found", path: input.path };
    },

    async searchPages(conversationId, input) {
      const bot = await writable(conversationId);
      if (typeof bot === "string") return { status: "disabled" };
      const hits = searchBotMemoryPages(bot.id, input.query);
      return hits === null ? { status: "vague" } : { status: "found", hits };
    },
  };
}

export const memoryStore = createMemoryStore();
