import { definePlugin } from "@tiny-agents/plugin";
import { createT3CodeWorker, mcpEndpoint } from "@tiny-agents/t3code";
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
          hint: "Filled in by Sign in, which lasts 30 days. If T3 Code asks for a pairing code, run `t3 auth pairing create` on the T3 Code machine.",
        },
        t3codeOrchestratorThread: {
          label: "Send T3 Code work to orchestrator thread",
          hint: "The id of the T3 Code thread that orchestrates your work, such as your Chief of Staff thread. Each request is queued there and its result comes back as structured output. Leave it empty to give each task its own T3 Code thread.",
          placeholder: "9ed47e88-af89-4260-a71b-bc0aa0c5456e",
          problem: (value) =>
            /^\S+$/.test(value.trim()) ? undefined : "Enter one T3 Code thread id, with no spaces.",
        },
      },
      signIn: {
        tokenSetting: "t3codeToken",
        server: (setting) => {
          const url = setting("t3codeUrl")?.trim();
          return url ? mcpEndpoint(url) : undefined;
        },
      },
      create: ({ setting }) =>
        createT3CodeWorker({
          url: () => setting("t3codeUrl"),
          token: () => setting("t3codeToken"),
          orchestratorThread: () => setting("t3codeOrchestratorThread"),
        }),
    },
  },
});
