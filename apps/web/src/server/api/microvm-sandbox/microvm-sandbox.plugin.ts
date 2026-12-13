import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { microvmPlace } from "./microvm-sandbox.place";

export const microvmSandboxPlugin: AppPlugin = definePlugin({
  id: "microvm-sandbox",
  surface: { sandboxPlace: microvmPlace },
});
