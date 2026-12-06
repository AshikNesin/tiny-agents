import { createCodeToolkit, createProjectToolkit } from "@tiny-agents/agent";
import { PROVIDER_KINDS } from "@tiny-agents/models";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { sandboxConnection } from "../sandbox/sandbox-host";
import { startCode } from "./code.boot";
import { codeStore } from "./code.bots";
import { setCodeBranchNamer } from "./code.naming";
import codeProjectRoutes from "./code.projects.routes";
import codeRoutes from "./code.routes";
import codeWebhookRoutes from "./code.webhook";

const SETUP_HINT = "Turn on Sandbox in Settings → Features to hand coding work to a coding agent.";

export const codePlugin: AppPlugin = definePlugin({
  id: "code",
  defaults: { bots: ["code"], projectBots: ["project"] },
  toolsets: ({ env, config }) => {
    const harnessAccount = config.providers.some(
      (p) => p.enabled && PROVIDER_KINDS[p.kind].engine !== "pi",
    );
    const code =
      harnessAccount || sandboxConnection(env) ? { store: codeStore } : { setupHint: SETUP_HINT };
    return [createCodeToolkit(code), createProjectToolkit(code)];
  },
  surface: { routes: [codeRoutes, codeProjectRoutes], open: codeWebhookRoutes },
  start({ runtime, sideCaller }) {
    setCodeBranchNamer(sideCaller && { sideCaller });
    return { stop: startCode(runtime) };
  },
});
