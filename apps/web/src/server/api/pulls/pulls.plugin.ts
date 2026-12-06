import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { registerPullJobs } from "./pulls.reconcile";
import pullsRoutes from "./pulls.routes";

export const pullsPlugin: AppPlugin = definePlugin({
  id: "pulls",
  surface: { routes: pullsRoutes, jobs: registerPullJobs },
});
