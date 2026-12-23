import { logger } from "@groot/core/logger";
import { createRoutinesToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import { NotificationEvents } from "../../server/api/notifications/notifications.slot";
import type { AppPlugin } from "../../server/plugins";
import { createRoutineRunResolver } from "./server/routines.fire";
import { hookRouter } from "./server/routines.hooks";
import { routineConversationOwner } from "./server/routines.owner";
import { ROUTINE_EVENTS } from "./server/routines.notifications";
import routinesRoutes from "./server/routines.routes";
import { registerRoutineJobs, scheduleRoutinesTick, setRoutinesHost } from "./server/routines.tick";
import { createRoutineStore } from "./server/routines.toolkit-store";

export const routinesPlugin: AppPlugin = definePlugin({
  id: "routines",
  defaults: { bots: ["routines"] },
  toolsets: () => [createRoutinesToolkit(createRoutineStore())],
  give: [NotificationEvents.give(ROUTINE_EVENTS)],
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
