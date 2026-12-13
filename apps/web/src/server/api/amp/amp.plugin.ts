import { createAmpWorker } from "@tiny-agents/amp";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";

export const ampPlugin: AppPlugin = definePlugin({
  id: "amp",
  surface: {
    codeWorker: {
      id: "amp",
      options: {
        ampAccessToken: {
          secret: true,
          label: "Amp access token",
          hint: "A personal access token from ampcode.com, Settings. It needs the scopes amp.api:threads:write, amp.api:threads.meta:read and amp.api:threads.contents:read.",
          placeholder: "sgamp_user_…",
        },
      },
      create: ({ setting }) => createAmpWorker({ token: () => setting("ampAccessToken") }),
    },
  },
});
