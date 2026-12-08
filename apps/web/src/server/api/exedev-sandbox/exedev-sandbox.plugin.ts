import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { exedevPlace } from "./exedev-sandbox.place";

export const exedevSandboxPlugin: AppPlugin = definePlugin({
  id: "exedev-sandbox",
  surface: { sandboxPlace: exedevPlace },
});
