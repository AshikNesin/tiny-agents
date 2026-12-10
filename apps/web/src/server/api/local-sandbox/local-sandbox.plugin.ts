import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { localSandboxPlace } from "./local-sandbox.place";

export const localSandboxPlugin: AppPlugin = definePlugin({
  id: "local-sandbox",
  surface: { sandboxPlace: localSandboxPlace },
});
