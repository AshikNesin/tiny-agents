import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { app } from "../../server/app-root";
import { assistantConversationOwner } from "./server/assistants.owner";
import assistantsRoutes from "./server/assistants.routes";
import { assistantTools, forgetAssistantState, trackApproval } from "./server/assistants.service";

export const assistantsPlugin: AppPlugin = definePlugin({
  id: "assistants",
  surface: {
    routes: assistantsRoutes,
    ownsConversation: assistantConversationOwner,
    mcpTools: async (caller) => {
      const runtime = app().runtime;
      return runtime ? assistantTools(caller, runtime) : [];
    },
  },
  start({ runtime }) {
    const off = runtime.onWait(trackApproval);
    return {
      stop() {
        off();
        forgetAssistantState();
      },
    };
  },
});
