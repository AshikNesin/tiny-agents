import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { SandboxPlaces } from "../../server/api/sandbox/sandbox-place";
import { vmPlace } from "./server/vm-sandbox.place";

export const vmSandboxPlugin: AppPlugin = definePlugin({
  id: "vm-sandbox",
  give: [SandboxPlaces.give(vmPlace)],
});
