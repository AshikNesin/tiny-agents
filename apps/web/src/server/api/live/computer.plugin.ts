import { createComputerToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { app } from "../../app-root";
import {
  computerProfileForConversation,
  computerSetupHint,
  getComputerSessions,
} from "../bots/computer.sessions";
import { createVaultBroker } from "../vault/vault.broker";

export const computerPlugin: AppPlugin = definePlugin({
  id: "computer",
  toolsets: ({ env }) => [
    createComputerToolkit({
      sessions: getComputerSessions(env) ?? undefined,
      resolveProfile: computerProfileForConversation,
      setupHint: computerSetupHint(env),
      vault: createVaultBroker(),
      ownerWaits: app().ownerWaits,
    }),
  ],
});
