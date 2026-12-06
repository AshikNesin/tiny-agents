import { logger } from "@groot/core/logger";
import { createRoutinesToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { rearmRoutinesOnBoot } from "./routines.arming";
import { hookRouter } from "./routines.hooks";
import { registerRoutineJobs } from "./routines.jobs";
import routinesRoutes from "./routines.routes";
import { createRoutineRunResolver } from "./routines.runs";
import { routineConversationOwner } from "./routines.owner";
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
  start({ runtime }) {
    void rearmRoutinesOnBoot();
    const runs = createRoutineRunResolver(runtime);
    void runs
      .bootSweep()
      .catch((error: unknown) => logger.warn({ error }, "The routine runs boot sweep failed"));
    return {
      on: {
        "turn.ended": ({ conversationId, chat }) => runs.resolveConversation(conversationId, chat),
      },
    };
  },
});
