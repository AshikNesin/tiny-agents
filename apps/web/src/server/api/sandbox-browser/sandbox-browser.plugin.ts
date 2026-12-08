import { definePlugin } from "@tiny-agents/plugin";
import { createRemoteCdpTransport } from "@tiny-agents/sandbox/browser";
import type { AppPlugin } from "../../plugins";
import type { AppBrowserPlace } from "../bots/browser-place";
import { sandboxConfigured, sandboxConnection } from "../sandbox/sandbox-host";

const sandboxBrowserPlace: AppBrowserPlace = {
  id: "sandbox",
  label: "The sandbox",
  note: "Chrome on the sandbox, with a live view you can watch and take over.",
  claims: ({ env }) => sandboxConnection(env) !== undefined,
  transport: ({ env }, region) => {
    const connection = sandboxConnection(env);
    if (!connection) {
      throw new Error(
        "The browser runs on the sandbox, but no sandbox is set. Turn on Sandbox and set its host in Settings → Features.",
      );
    }
    return createRemoteCdpTransport({ connection, ...region });
  },
  liveViewHint: ({ env }) =>
    sandboxConfigured(env)
      ? undefined
      : "Turn on Sandbox and set its host in Settings → Features for a live browser on the sandbox VM.",
};

export const sandboxBrowserPlugin: AppPlugin = definePlugin({
  id: "sandbox-browser",
  surface: { browserPlace: sandboxBrowserPlace },
});
