import { logger } from "@groot/core/logger";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import {
  createCallController,
  peekCallController,
  setCallController,
} from "./server/calls.instance";
import callsRoutes from "./server/calls.routes";
import { attachCallsWs } from "./server/calls.ws";

export const callsPlugin: AppPlugin = definePlugin({
  id: "calls",
  surface: {
    routes: callsRoutes,
    attach: (server) =>
      attachCallsWs(server, (userId, callId) => {
        return peekCallController()?.mediaFor(userId, callId) ?? null;
      }),
  },
  model: {
    before(request) {
      return peekCallController()?.beforeModel(request);
    },
  },
  start({ runtime, channel }) {
    const controller = createCallController({ runtime, channel });
    setCallController(controller);
    void controller.cleanupStaleSessions().catch((error: unknown) => {
      logger.warn({ error }, "Calls: failed to clean up stale voice call sessions on boot");
    });
    return {
      stop: async () => {
        await controller.stop();
        setCallController(undefined);
      },
    };
  },
});
