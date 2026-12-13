import type { PastChatStore } from "@tiny-agents/agent";
import { ownerOrNone } from "../bots/bots.owner";
import { searchChatLog } from "./past-chats.log";

const DAY_MS = 24 * 60 * 60 * 1000;

export function createPastChatStore(): PastChatStore {
  return {
    async search(conversationId, input) {
      const owner = await ownerOrNone(conversationId);
      if (!owner?.bot.memoryEnabled) return { status: "disabled" };
      const hits = searchChatLog(owner.bot.id, {
        query: input.query,
        ...(input.since ? { since: new Date(`${input.since}T00:00:00.000Z`) } : {}),
        ...(input.until
          ? { until: new Date(new Date(`${input.until}T00:00:00.000Z`).getTime() + DAY_MS - 1) }
          : {}),
      });
      return hits === null ? { status: "vague" } : { status: "found", hits };
    },
  };
}

export const pastChatStore = createPastChatStore();
