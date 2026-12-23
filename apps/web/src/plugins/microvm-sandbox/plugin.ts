import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { SandboxPlaces } from "../../server/api/sandbox/sandbox-place";
import { microvmPlace } from "./server/microvm-sandbox.place";

export const microvmSandboxPlugin: AppPlugin = definePlugin({
  id: "microvm-sandbox",
  give: [SandboxPlaces.give(microvmPlace)],
});
