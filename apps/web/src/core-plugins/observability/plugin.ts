import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import observabilityRoutes from "./server/observability.routes";

export const observabilityPlugin: AppPlugin = definePlugin({
  id: "observability",
  surface: { routes: observabilityRoutes },
});
