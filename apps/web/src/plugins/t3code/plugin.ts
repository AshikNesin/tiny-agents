import { createCodeToolkit } from "@tiny-agents/agent";
import { logger } from "@groot/core/logger";
import { notificationService } from "@groot/core/notification/notification.service";
import { definePlugin } from "@tiny-agents/plugin";
import { app } from "../../server/app-root";
import type { AppPlugin } from "../../server/plugins";
import { sandboxConnection } from "../../server/api/sandbox/sandbox-host";
import { codeStore } from "./server/handoffs.service";
import { sandboxPullReader } from "./server/handoffs.github";
import { sandboxOwner } from "./server/handoffs.owner";
import { startSandboxWorker } from "./server/handoffs.sandbox";
import { deliverHandoffReply, startHandoffWatch, type HandoffWatch } from "./server/handoffs.watch";
import t3codeRoutes, { t3codeOpenRoutes } from "./server/t3code.routes";

export const t3codePlugin: AppPlugin = definePlugin({
  id: "t3code",
  defaults: { bots: ["code"] },
  toolsets: () => [createCodeToolkit({ store: codeStore })],
  surface: { routes: t3codeRoutes, open: t3codeOpenRoutes, ownsConversation: sandboxOwner },
  start({ runtime, channel }) {
    const github = sandboxPullReader();
    let watch: HandoffWatch | undefined;
    const sandbox = startSandboxWorker({
      runtime,
      channel,
      connection: () => sandboxConnection(),
      github,
      reported: () => void watch?.tick(),
    });
    app().t3code.sandbox = sandbox;
    watch = startHandoffWatch({
      deliver: (owed) => deliverHandoffReply(runtime, owed),
      notify: (notification) => notificationService.notify(notification),
      github,
    });
    return {
      on: {
        "turn.ended": ({ conversationId }) =>
          sandbox
            .turnEnded(conversationId)
            .catch((error: unknown) =>
              logger.warn({ error, conversationId }, "Sandbox hand-off: settling a turn failed"),
            ),
      },
      stop: () => {
        watch?.stop();
        if (app().t3code.sandbox === sandbox) app().t3code.sandbox = undefined;
      },
    };
  },
});
