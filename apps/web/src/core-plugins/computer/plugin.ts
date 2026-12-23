import { createComputerToolkit } from "@tiny-agents/agent";
import { closeAllComputerSessions } from "@tiny-agents/sandbox/computer";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { app } from "../../server/app-root";
import {
  computerProfileForConversation,
  computerSetupHint,
  getComputerSessions,
} from "../../server/api/live/computer.sessions";
import { createVaultBroker } from "../../server/api/vault/vault.broker";
import { attachComputerVnc } from "./server/computer.vnc";

export const computerPlugin: AppPlugin = definePlugin({
  id: "computer",
  feature: "computer",
  defaults: { bots: ["computer"] },
  toolsets: ({ env }) => [
    createComputerToolkit({
      sessions: getComputerSessions(env) ?? undefined,
      resolveProfile: computerProfileForConversation,
      setupHint: computerSetupHint(env),
      vault: createVaultBroker(),
      ownerWaits: app().ownerWaits,
    }),
  ],
  surface: { attach: attachComputerVnc },
  start: () => ({ stop: () => closeAllComputerSessions() }),
});
