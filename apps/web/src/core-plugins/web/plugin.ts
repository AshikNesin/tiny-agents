import { createWebToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { option } from "../../server/api/options/options";
import { createVaultBroker } from "../../server/api/vault/vault.broker";

export const webPlugin: AppPlugin = definePlugin({
  id: "web",
  feature: "webSearch",
  defaults: { bots: ["web"] },
  toolsets: ({ env }) => [
    createWebToolkit({ apiKey: option("tinyfishApiKey", env), vault: createVaultBroker() }),
  ],
});
