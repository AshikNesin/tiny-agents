import { logger } from "@groot/core/logger";
import { createMemoryCapability } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { conversationOwner } from "../bots/bots.owner";
import memoriesRoutes from "./memories.routes";
import { memoryCaptureStep } from "./memories.runner";
import { memoryStore } from "./memories.store";
import { registerMemoryTidyJob, scheduleMemoryTidy, setMemoryTidier } from "./memories.tidy";

export const memoryPlugin: AppPlugin = definePlugin({
  id: "memory",
  defaults: { bots: ["memory"], projectBots: ["memory"] },
  toolsets: () => [createMemoryCapability(memoryStore)],
  surface: { routes: memoriesRoutes, jobs: registerMemoryTidyJob },
  start({ runtime, sideCaller }) {
    setMemoryTidier(sideCaller && { sideCaller });
    void scheduleMemoryTidy().catch((error: unknown) =>
      logger.warn({ error }, "Scheduling the weekly memory tidy failed"),
    );
    const capture = memoryCaptureStep(
      sideCaller,
      async (id) => (await runtime.readChat(id)).messages,
    );
    if (!capture) return;
    return {
      on: {
        "turn.ended": ({ conversationId, chat }) =>
          capture.onSettled.run({
            conversationId,
            chat,
            owner: () => conversationOwner(conversationId),
          }),
      },
      stop: () => capture.stop(),
    };
  },
});
