import { createCodingToolkit, createSandboxToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { option } from "../options/options";
import { createVaultBroker } from "../vault/vault.broker";
import { sandboxConnection, sandboxSetupHint } from "./sandbox-host";

export const sandboxPlugin: AppPlugin = definePlugin({
  id: "sandbox",
  feature: "sandbox",
  defaults: { bots: ["sandbox"] },
  toolsets: ({ env }) => {
    const sandbox = { connection: sandboxConnection(env), setupHint: sandboxSetupHint(env) };
    return [
      createSandboxToolkit({
        ...sandbox,
        vault: createVaultBroker(),
        egressAllowlist: option("sandboxEgressAllowlist", env),
      }),
      createCodingToolkit(sandbox),
    ];
  },
});
