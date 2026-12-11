import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { app } from "../../app-root";
import { assistantConversationOwner } from "./assistants.owner";
import assistantsRoutes from "./assistants.routes";
import { assistantTools, forgetAssistantState, trackApproval } from "./assistants.service";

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
