import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { SandboxPlaces } from "../../server/api/sandbox/sandbox-place";
import { localSandboxPlace } from "./server/local-sandbox.place";

export const localSandboxPlugin: AppPlugin = definePlugin({
  id: "local-sandbox",
  give: [SandboxPlaces.give(localSandboxPlace)],
});
