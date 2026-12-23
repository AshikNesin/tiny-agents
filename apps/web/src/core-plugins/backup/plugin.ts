import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import backupRoutes from "./server/backup.routes";

export const backupPlugin: AppPlugin = definePlugin({
  id: "backup",
  surface: { routes: backupRoutes },
});
