import { definePlugin } from "@tiny-agents/plugin";
import {
  createRemoteCdpTransport,
  SANDBOX_BROWSER_PROFILES_DIR,
} from "@tiny-agents/sandbox/browser";
import type { AppPlugin } from "../../server/plugins";
import { BrowserPlaces, type AppBrowserPlace } from "../../server/api/bots/browser-place";
import { sandboxConnection, sandboxSetupHint } from "../../server/api/sandbox/sandbox-host";

const sandboxBrowserPlace: AppBrowserPlace = {
  id: "sandbox",
  label: "The sandbox",
  note: "Chrome on the sandbox, with a live view you can watch and take over.",
  claims: ({ env }) => sandboxConnection(env) !== undefined,
  transport: ({ env }, region) => {
    const connection = sandboxConnection(env);
    if (!connection) {
      throw new Error(
        `The browser runs on the sandbox, but no sandbox is set. ${sandboxSetupHint(env) ?? "Set up the sandbox in Settings → Features."}`,
      );
    }
    return createRemoteCdpTransport({ connection, ...region });
  },
  sandboxProfilesDir: SANDBOX_BROWSER_PROFILES_DIR,
  liveViewHint: ({ env }) => sandboxSetupHint(env),
};

export const sandboxBrowserPlugin: AppPlugin = definePlugin({
  id: "sandbox-browser",
  give: [BrowserPlaces.give(sandboxBrowserPlace)],
});
