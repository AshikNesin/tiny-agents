import dayjs from "dayjs";
import utc from "dayjs/plugin/utc.js";
import type { PastChatStore } from "@tiny-agents/agent";
import { ownerOrNone } from "../../../server/api/bots/bots.owner";
import { searchChatLog } from "./past-chats.log";

dayjs.extend(utc);

export function createPastChatStore(): PastChatStore {
  return {
    async search(conversationId, input) {
      const owner = await ownerOrNone(conversationId);
      if (!owner?.bot.memoryEnabled) return { status: "disabled" };
      const hits = searchChatLog(owner.bot.id, {
        query: input.query,
        ...(input.since ? { since: dayjs.utc(input.since).startOf("day").toDate() } : {}),
        ...(input.until ? { until: dayjs.utc(input.until).endOf("day").toDate() } : {}),
      });
      return hits === null ? { status: "vague" } : { status: "found", hits };
    },
  };
}

export const pastChatStore = createPastChatStore();
