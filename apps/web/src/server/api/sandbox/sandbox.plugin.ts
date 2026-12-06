import { createCodingToolkit, createSandboxToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { option } from "../options/options";
import { createVaultBroker } from "../vault/vault.broker";
import { sandboxConnection } from "./sandbox-host";

export const sandboxPlugin: AppPlugin = definePlugin({
  id: "sandbox",
  feature: "sandbox",
  defaults: { bots: ["sandbox"] },
  toolsets: ({ env }) => [
    createSandboxToolkit({
      connection: sandboxConnection(env),
      vault: createVaultBroker(),
      egressAllowlist: option("sandboxEgressAllowlist", env),
    }),
    createCodingToolkit({ connection: sandboxConnection(env) }),
  ],
});
