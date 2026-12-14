import { createCodeToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import { pluginCodeWorkers, type AppPlugin } from "../../plugins";
import { workerSetting } from "../options/worker-settings";
import { sandboxConnection, sandboxSetupHint } from "../sandbox/sandbox-host";
import { startCode } from "./code.boot";
import { codeStore } from "./code.bots";
import { nativeHarness } from "./code.registry";
import codeProjectRoutes from "./code.projects.routes";
import codeRoutes from "./code.routes";
import codeWebhookRoutes from "./code.webhook";

export const codePlugin: AppPlugin = definePlugin({
  id: "code",
  defaults: { bots: ["code"], projectBots: ["code"] },
  toolsets: ({ env }) => {
    const setupHint = sandboxSetupHint(env);
    const workerReady = pluginCodeWorkers().some(
      (offer) => !offer.create({ setting: workerSetting(offer, env) }).problem(),
    );
    const code =
      workerReady || (sandboxConnection(env) && !setupHint) ? { store: codeStore } : { setupHint };
    return [createCodeToolkit(code)];
  },
  surface: {
    routes: [codeRoutes, codeProjectRoutes],
    open: codeWebhookRoutes,
    codeHarness: nativeHarness,
  },
  start({ runtime }) {
    return { stop: startCode(runtime) };
  },
});
