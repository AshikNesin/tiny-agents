import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { getAgentRuntime } from "../bots/bots.runtime";
import { assistantConversationOwner } from "./assistants.owner";
import assistantsRoutes from "./assistants.routes";
import { assistantTools, forgetAssistantState, trackApproval } from "./assistants.service";

export const assistantsPlugin: AppPlugin = definePlugin({
  id: "assistants",
  surface: {
    routes: assistantsRoutes,
    ownsConversation: assistantConversationOwner,
    mcpTools: (caller) => assistantTools(caller, getAgentRuntime()),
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
