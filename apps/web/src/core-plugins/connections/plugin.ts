import { logger } from "@groot/core/logger";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { getConnectionManager } from "./server/connections.manager";
import connectionsRoutes, { publicConnectionsRouter } from "./server/connections.routes";

export const connectionsPlugin: AppPlugin = definePlugin({
  id: "connections",
  surface: { routes: connectionsRoutes, open: publicConnectionsRouter.hono },
  start({ runtime }) {
    void getConnectionManager()
      .start(runtime)
      .catch((error: unknown) => logger.error({ error }, "Failed to start MCP connections"));
    return { stop: () => getConnectionManager().close() };
  },
});
