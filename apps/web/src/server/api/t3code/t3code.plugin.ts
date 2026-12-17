import { createCodeToolkit } from "@tiny-agents/agent";
import { logger } from "@groot/core/logger";
import { notificationService } from "@groot/core/notification/notification.service";
import { definePlugin } from "@tiny-agents/plugin";
import { app } from "../../app-root";
import type { AppPlugin } from "../../plugins";
import { sandboxConnection } from "../sandbox/sandbox-host";
import { codeStore } from "./handoffs.service";
import { sandboxPullReader } from "./handoffs.github";
import { sandboxOwner } from "./handoffs.owner";
import { startSandboxWorker } from "./handoffs.sandbox";
import { deliverHandoffReply, startHandoffWatch, type HandoffWatch } from "./handoffs.watch";
import t3codeRoutes, { t3codeOpenRoutes } from "./t3code.routes";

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
      sandbox,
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
