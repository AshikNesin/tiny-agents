import { createBrowserToolkit } from "@tiny-agents/agent";
import { closeAllBrowserSessions } from "@tiny-agents/sandbox/browser";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { app } from "../../app-root";
import { getBrowserSessions } from "../bots/browser.sessions";
import { browserTargetForConversation } from "../bots/browser.targets";
import { option } from "../options/options";
import { createVaultBroker } from "../vault/vault.broker";
import { attachBrowserVnc } from "./browser.vnc";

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
