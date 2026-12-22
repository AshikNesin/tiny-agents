import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { BotBrowserPlaces } from "../bots/browser-place";
import { prepareWithLogins } from "./logins";
import { ownChromePlace } from "./own-chrome.place";
import { ownChromeOpenRoutes, ownChromeRoutes } from "./own-chrome.routes";
import { attachOwnChrome } from "./own-chrome.socket";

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
