import { definePlugin } from "@tiny-agents/plugin";
import { createCdpTransport } from "@tiny-agents/sandbox/browser";
import type { AppPlugin } from "../../plugins";
import type { AppBrowserPlace } from "../bots/browser-place";

const cdpBrowserPlace: AppBrowserPlace = {
  id: "cdp",
  label: "A browser at a CDP URL",
  claims: (env) => Boolean(env.BROWSER_CDP_URL),
  transport: (env) => {
    const cdpUrl = env.BROWSER_CDP_URL;
    if (!cdpUrl) throw new Error("BROWSER_PROVIDER is cdp, but BROWSER_CDP_URL is not set.");
    return createCdpTransport({
      cdpUrl,
      ...(env.BROWSER_CDP_TOKEN
        ? { headers: { Authorization: `Bearer ${env.BROWSER_CDP_TOKEN}` } }
        : {}),
    });
  },
  liveViewHint: () =>
    "The browser runs at BROWSER_CDP_URL, which has no live view here. Open its service's own page to watch it.",
};

export const cdpBrowserPlugin: AppPlugin = definePlugin({
  id: "cdp-browser",
  surface: { browserPlace: cdpBrowserPlace },
});
