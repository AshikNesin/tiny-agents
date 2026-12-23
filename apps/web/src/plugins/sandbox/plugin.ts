import { createSandboxToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { option } from "../../server/api/options/options";
import { createVaultBroker } from "../../server/api/vault/vault.broker";
import { sandboxConnection, sandboxSetupHint } from "../../server/api/sandbox/sandbox-host";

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
    ];
  },
});
