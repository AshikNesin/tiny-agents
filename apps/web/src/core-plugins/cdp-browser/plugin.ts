import { definePlugin } from "@tiny-agents/plugin";
import { createCdpTransport } from "@tiny-agents/sandbox/browser";
import type { AppPlugin } from "../../server/plugins";
import { BrowserPlaces, type AppBrowserPlace } from "../../server/api/live/browser-place";

type CdpKey = "browserCdpUrl" | "browserCdpToken";

function cdpUrlProblem(value: string): string | undefined {
  try {
    const { protocol } = new URL(value);
    if (["ws:", "wss:", "http:", "https:"].includes(protocol)) return undefined;
  } catch {
    return `"${value}" is not a URL, e.g. wss://browser.example/devtools/browser/abc.`;
  }
  return "A CDP URL starts with ws://, wss://, http:// or https://.";
}

const cdpBrowserPlace: AppBrowserPlace<CdpKey> = {
  id: "cdp",
  label: "A CDP URL",
  note: "Any browser that speaks the Chrome DevTools Protocol, such as a hosted browser service. It has no live view here.",
  options: {
    browserCdpUrl: {
      env: "BROWSER_CDP_URL",
      label: "CDP URL",
      hint: "The browser's DevTools WebSocket (ws:// or wss://) or HTTP endpoint.",
      placeholder: "wss://browser.example/devtools/browser/…",
      problem: cdpUrlProblem,
    },
    browserCdpToken: {
      env: "BROWSER_CDP_TOKEN",
      secret: true,
      label: "Token",
      hint: "Sent as a bearer token with the connection. Leave empty if the URL needs none.",
    },
  },
  claims: ({ setting }) => Boolean(setting("browserCdpUrl")),
  transport: ({ setting }) => {
    const cdpUrl = setting("browserCdpUrl");
    if (!cdpUrl) {
      throw new Error(
        "The browser runs at a CDP URL, but none is set. Set it in Settings → Browser.",
      );
    }
    const token = setting("browserCdpToken");
    return createCdpTransport({
      cdpUrl,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    });
  },
  liveViewHint: () =>
    "The browser runs at a CDP URL, which has no live view here. Open its service's own page to watch it.",
};

export const cdpBrowserPlugin: AppPlugin = definePlugin({
  id: "cdp-browser",
  give: [BrowserPlaces.give(cdpBrowserPlace)],
});
