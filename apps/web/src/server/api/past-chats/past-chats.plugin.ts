import { logger } from "@groot/core/logger";
import { createPastChatsToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { conversationOwner } from "../bots/bots.owner";
import { createChatLogSync } from "./past-chats.sync";
import { pastChatStore } from "./past-chats.store";

export const pastChatsPlugin: AppPlugin = definePlugin({
  id: "past-chats",
  defaults: { bots: ["past-chats"], projectBots: ["past-chats"] },
  toolsets: () => [createPastChatsToolkit(pastChatStore)],
  start({ runtime }) {
    const sync = createChatLogSync(runtime);
    void sync
      .catchUp()
      .then((result) => logger.info({ ...result }, "Chat search log caught up"))
      .catch((error: unknown) => logger.warn({ error }, "Chat search log catch-up failed"));
    return {
      on: {
        "turn.ended": async ({ conversationId }) => {
          const owner = await conversationOwner(conversationId);
          if (owner?.kind !== "chat" || !owner.bot.memoryEnabled) return;
          await sync.copy(owner.bot.id, String(conversationId));
        },
      },
      stop: () => sync.stop(),
    };
  },
});
