import { logger } from "@groot/core/logger";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { CallController } from "./server/call-controller";
import { peekCallController, setCallController } from "./server/calls.instance";
import callsRoutes from "./server/calls.routes";
import { createGptLiveVoiceLine } from "./server/gpt-live";

export const callsPlugin: AppPlugin = definePlugin({
  id: "calls",
  surface: { routes: callsRoutes },
  model: {
    before(request) {
      return peekCallController()?.beforeModel(request);
    },
  },
  start({ runtime, channel }) {
    const controller = new CallController({
      voiceLine: createGptLiveVoiceLine(),
      runtime,
      channel,
    });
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
