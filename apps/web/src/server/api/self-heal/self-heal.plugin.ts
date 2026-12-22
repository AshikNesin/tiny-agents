import { config } from "@groot/core/config";
import { notificationService } from "@groot/core/notification/notification.service";
import { definePlugin } from "@tiny-agents/plugin";
import { app } from "../../app-root";
import type { AppPlugin } from "../../plugins";
import { sandboxPullReader } from "../t3code/handoffs.github";
import { startCapture } from "./self-heal.capture";
import selfHealRoutes from "./self-heal.routes";
import { startSelfHeal } from "./self-heal.run";

export const selfHealPlugin: AppPlugin = definePlugin({
  id: "self-heal",
  surface: { routes: selfHealRoutes },
  start({ sideCaller }) {
    const build = config.sentry.release ?? null;
    const capture = startCapture(build);
    const loop = startSelfHeal({
      sideCaller,
      github: sandboxPullReader(),
      notify: (notification) => notificationService.notify(notification),
      capture,
      build,
    });
    app().selfHeal = loop;
    return {
      async stop() {
        loop.stop();
        if (app().selfHeal === loop) app().selfHeal = undefined;
        await capture.stop();
      },
    };
  },
});
