import { logger } from "@groot/core/logger";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { registerReviewPruneJob, scheduleReviewPrune } from "./reviews.prune";
import reviewsRoutes from "./reviews.routes";

export const reviewsPlugin: AppPlugin = definePlugin({
  id: "reviews",
  surface: { routes: reviewsRoutes, jobs: registerReviewPruneJob },
  start() {
    void scheduleReviewPrune().catch((error: unknown) =>
      logger.warn({ error }, "Scheduling the daily PR review checkout prune failed"),
    );
  },
});
