import { definePlugin } from "@tiny-agents/plugin";
import { createChromiumTransport } from "@tiny-agents/sandbox/browser";
import type { AppPlugin } from "../../server/plugins";
import { BrowserPlaces, type AppBrowserPlace } from "../../server/api/bots/browser-place";
import { sandboxSetupHint } from "../../server/api/sandbox/sandbox-host";
import { browserProfilesDir } from "../../server/env";

const localBrowserPlace: AppBrowserPlace = {
  id: "local",
  label: "This server",
  note: "Headless Chromium on this server. It needs Chromium installed and a lot of memory, and has no live view.",
  claims: ({ env }) => Boolean(env.BROWSER_EXECUTABLE_PATH),
  transport: ({ env }, region) =>
    createChromiumTransport({
      profilesDir: browserProfilesDir(env),
      ...(env.BROWSER_EXECUTABLE_PATH ? { executablePath: env.BROWSER_EXECUTABLE_PATH } : {}),
      ...region,
    }),
  liveViewHint: ({ env }) =>
    env.BROWSER_EXECUTABLE_PATH
      ? "BROWSER_EXECUTABLE_PATH runs a headless browser on this server, so there is nothing to show. Unset it and turn on Sandbox in Settings → Features for a live browser on the sandbox VM."
      : `Bots browse headless on this server, so there is nothing to show. For a live browser on the sandbox: ${sandboxSetupHint(env) ?? "set up the sandbox in Settings → Features."}`,
};

export const localBrowserPlugin: AppPlugin = definePlugin({
  id: "local-browser",
  give: [BrowserPlaces.give(localBrowserPlace)],
});
