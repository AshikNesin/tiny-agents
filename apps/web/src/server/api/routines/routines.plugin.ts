import { logger } from "@groot/core/logger";
import { createRoutinesToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { createRoutineRunResolver } from "./routines.fire";
import { hookRouter } from "./routines.hooks";
import { routineConversationOwner } from "./routines.owner";
import routinesRoutes from "./routines.routes";
import { registerRoutineJobs, scheduleRoutinesTick, setRoutinesHost } from "./routines.tick";
import { createRoutineStore } from "./routines.toolkit-store";

export const routinesPlugin: AppPlugin = definePlugin({
  id: "routines",
  defaults: { bots: ["routines"], projectBots: ["routines"] },
  toolsets: () => [createRoutinesToolkit(createRoutineStore())],
  surface: {
    routes: routinesRoutes,
    open: hookRouter.hono,
    jobs: registerRoutineJobs,
    ownsConversation: routineConversationOwner,
  },
  start({ runtime, channel }) {
    const host = { runtime, channel };
    setRoutinesHost(host);
    void scheduleRoutinesTick().catch((error: unknown) =>
      logger.warn({ error }, "Scheduling the routines tick failed"),
    );
    const runs = createRoutineRunResolver(host);
    void runs
      .sweep()
      .catch((error: unknown) => logger.warn({ error }, "The routine runs boot sweep failed"));
    return {
      on: {
        "turn.ended": ({ conversationId, chat }) => runs.resolveConversation(conversationId, chat),
      },
      stop() {
        setRoutinesHost(undefined);
      },
    };
  },
});
