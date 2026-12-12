import { definePlugin } from "@tiny-agents/plugin";
import { createT3CodeWorker } from "@tiny-agents/t3code";
import type { AppPlugin } from "../../plugins";

export const t3codePlugin: AppPlugin = definePlugin({
  id: "t3code",
  surface: {
    codeWorker: {
      id: "t3code",
      options: {
        t3codeUrl: {
          label: "T3 Code server URL",
          hint: "The address of your T3 Code server, or the MCP URL its Settings, Sharing & access copies.",
          placeholder: "https://t3.example.com",
          problem: (value) =>
            /^https?:\/\/\S+$/.test(value)
              ? undefined
              : "Enter a URL that starts with http:// or https://.",
        },
        t3codeToken: {
          secret: true,
          label: "T3 Code access token",
          hint: "A bearer token for the server's MCP endpoint. A full-access token lasts 30 days; make a pairing code with `t3 auth pairing create` on that machine to get one.",
        },
      },
      create: ({ setting }) =>
        createT3CodeWorker({
          url: () => setting("t3codeUrl"),
          token: () => setting("t3codeToken"),
        }),
    },
  },
});
