import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import dictationRoutes from "./server/dictation.routes";
import { attachDictationWs } from "./server/dictation.ws";

export const dictationPlugin: AppPlugin = definePlugin({
  id: "dictation",
  surface: { routes: dictationRoutes, attach: attachDictationWs },
});
