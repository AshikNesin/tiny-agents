import { createCodeToolkit } from "@tiny-agents/agent";
import { PROVIDER_KINDS } from "@tiny-agents/models";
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
  toolsets: ({ env, config }) => {
    const harnessAccount = config.providers.some(
      (p) => p.enabled && PROVIDER_KINDS[p.kind].engine !== "pi",
    );
    const setupHint = sandboxSetupHint(env);
    const workerReady = pluginCodeWorkers(env).some(
      (offer) => !offer.create({ setting: workerSetting(offer, env) }).problem(),
    );
    const code =
      harnessAccount || workerReady || (sandboxConnection(env) && !setupHint)
        ? { store: codeStore }
        : { setupHint };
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
