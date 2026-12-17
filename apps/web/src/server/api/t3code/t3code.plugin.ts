import { createCodeToolkit } from "@tiny-agents/agent";
import { notificationService } from "@groot/core/notification/notification.service";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { codeStore } from "./handoffs.service";
import { sandboxPullReader } from "./handoffs.github";
import { deliverHandoffReply, startHandoffWatch } from "./handoffs.watch";
import t3codeRoutes, { t3codeOpenRoutes } from "./t3code.routes";

export const t3codePlugin: AppPlugin = definePlugin({
  id: "t3code",
  defaults: { bots: ["code"] },
  toolsets: () => [createCodeToolkit({ store: codeStore })],
  surface: { routes: t3codeRoutes, open: t3codeOpenRoutes },
  start({ runtime }) {
    const watch = startHandoffWatch({
      deliver: (owed) => deliverHandoffReply(runtime, owed),
      notify: (notification) => notificationService.notify(notification),
      github: sandboxPullReader(),
    });
    return { stop: () => watch.stop() };
  },
});
