import { createBrowserToolkit } from "@tiny-agents/agent";
import { closeAllBrowserSessions } from "@tiny-agents/sandbox/browser";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { app } from "../../server/app-root";
import { getBrowserSessions } from "../../server/api/live/browser.sessions";
import { browserTargetForConversation } from "../../server/api/live/browser.targets";
import { option } from "../../server/api/options/options";
import { createVaultBroker } from "../../server/api/vault/vault.broker";
import { attachBrowserVnc } from "./server/browser.vnc";

export const browserPlugin: AppPlugin = definePlugin({
  id: "browser",
  feature: "browser",
  defaults: { bots: ["browser"] },
  toolsets: ({ env }) => [
    createBrowserToolkit({
      sessions: getBrowserSessions(env),
      resolveTarget: browserTargetForConversation,
      allowedPrivateHosts: option("browserAllowedPrivateHosts", env),
      vault: createVaultBroker(),
      ownerWaits: app().ownerWaits,
    }),
  ],
  surface: { attach: attachBrowserVnc },
  start: () => ({ stop: () => closeAllBrowserSessions() }),
});
