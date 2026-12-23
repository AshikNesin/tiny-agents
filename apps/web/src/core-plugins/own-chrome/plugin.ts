import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { BotBrowserPlaces } from "../../server/api/live/browser-place";
import { prepareWithLogins } from "./server/logins";
import { ownChromePlace } from "./server/own-chrome.place";
import { ownChromeOpenRoutes, ownChromeRoutes } from "./server/own-chrome.routes";
import { attachOwnChrome } from "./server/own-chrome.socket";

export const ownChromePlugin: AppPlugin = definePlugin({
  id: "own-chrome",
  surface: {
    routes: ownChromeRoutes,
    open: ownChromeOpenRoutes,
    attach: attachOwnChrome,
    prepareBrowser: prepareWithLogins,
  },
  give: [BotBrowserPlaces.give(ownChromePlace)],
});
