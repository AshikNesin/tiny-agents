import { createWebToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { option } from "../options/options";
import { createVaultBroker } from "../vault/vault.broker";

export const webPlugin: AppPlugin = definePlugin({
  id: "web",
  feature: "webSearch",
  defaults: { bots: ["web"], projectBots: ["web"] },
  toolsets: ({ env }) => [
    createWebToolkit({ apiKey: option("tinyfishApiKey", env), vault: createVaultBroker() }),
  ],
});
