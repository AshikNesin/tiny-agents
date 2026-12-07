import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { vmPlace } from "./vm-sandbox.place";

export const vmSandboxPlugin: AppPlugin = definePlugin({
  id: "vm-sandbox",
  surface: { sandboxPlace: vmPlace },
});
