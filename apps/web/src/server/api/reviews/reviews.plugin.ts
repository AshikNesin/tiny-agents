import { logger } from "@groot/core/logger";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { codeHub } from "../code/code.hub";
import { readReviewTurns } from "./reviews.findings";
import { registerReviewPruneJob, scheduleReviewPrune } from "./reviews.prune";
import reviewsRoutes from "./reviews.routes";

export const reviewsPlugin: AppPlugin = definePlugin({
  id: "reviews",
  surface: { routes: reviewsRoutes, jobs: registerReviewPruneJob },
  start() {
    void scheduleReviewPrune().catch((error: unknown) =>
      logger.warn({ error }, "Scheduling the daily PR review checkout prune failed"),
    );
    const hub = codeHub();
    if (!hub) {
      logger.warn(
        "Reviews: no Code hub runs, so the agent's reviews are not read; start the code plugin before reviews",
      );
      return undefined;
    }
    return { stop: readReviewTurns(hub) };
  },
});
