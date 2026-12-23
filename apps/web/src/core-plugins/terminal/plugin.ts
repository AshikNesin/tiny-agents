import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import terminalRoutes from "./server/terminal.routes";
import { attachTerminalWs } from "./server/terminal.ws";

export const terminalPlugin: AppPlugin = definePlugin({
  id: "terminal",
  surface: { routes: terminalRoutes, attach: attachTerminalWs },
});
