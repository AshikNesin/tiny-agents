import { createCodeToolkit, createProjectToolkit } from "@tiny-agents/agent";
import { PROVIDER_KINDS } from "@tiny-agents/models";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { sandboxConnection, sandboxSetupHint } from "../sandbox/sandbox-host";
import { startCode } from "./code.boot";
import { codeStore } from "./code.bots";
import codeProjectRoutes from "./code.projects.routes";
import codeRoutes from "./code.routes";
import codeWebhookRoutes from "./code.webhook";

export const codePlugin: AppPlugin = definePlugin({
  id: "code",
  defaults: { bots: ["code"], projectBots: ["project"] },
  toolsets: ({ env, config }) => {
    const harnessAccount = config.providers.some(
      (p) => p.enabled && PROVIDER_KINDS[p.kind].engine !== "pi",
    );
    const setupHint = sandboxSetupHint(env);
    const code =
      harnessAccount || (sandboxConnection(env) && !setupHint)
        ? { store: codeStore }
        : { setupHint };
    return [createCodeToolkit(code), createProjectToolkit(code)];
  },
  surface: { routes: [codeRoutes, codeProjectRoutes], open: codeWebhookRoutes },
  start({ runtime }) {
    return { stop: startCode(runtime) };
  },
});
