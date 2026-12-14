import { logger } from "@groot/core/logger";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { codeHub } from "../code/code.hub";
import { hearPullWebhooks, rearmReconcilers, registerPullJobs } from "./pulls.reconcile";
import pullsRoutes from "./pulls.routes";
import { offerPublisher, offerPullRecorder } from "../code/code.finish";
import {
  publishFinished,
  readPullTurns,
  readThreadChanges,
  recordWorkerPull,
} from "./pulls.service";

export const pullsPlugin: AppPlugin = definePlugin({
  id: "pulls",
  surface: { routes: pullsRoutes, jobs: registerPullJobs },
  start() {
    void rearmReconcilers()
      .then((armed) => armed && logger.info(`Pulls: re-armed ${armed} pull request reconciler(s)`))
      .catch((error: unknown) => logger.warn({ error }, "Pulls: could not re-arm PR reconcilers"));
    const stopWebhooks = hearPullWebhooks();
    const stopPublishing = offerPublisher(publishFinished);
    const stopRecording = offerPullRecorder(recordWorkerPull);
    const hub = codeHub();
    if (!hub) {
      logger.warn(
        "Pulls: no Code hub runs, so turn ends and thread changes are not read; start the code plugin before pulls",
      );
      return {
        stop() {
          stopWebhooks();
          stopPublishing();
          stopRecording();
        },
      };
    }
    const stopTurns = readPullTurns(hub);
    const stopChanges = readThreadChanges(hub);
    return {
      stop() {
        stopWebhooks();
        stopPublishing();
        stopRecording();
        stopTurns();
        stopChanges();
      },
    };
  },
});
