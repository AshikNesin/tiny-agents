import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { SandboxPlaces } from "../../server/api/sandbox/sandbox-place";
import { exedevPlace } from "./server/exedev-sandbox.place";

export const exedevSandboxPlugin: AppPlugin = definePlugin({
  id: "exedev-sandbox",
  give: [SandboxPlaces.give(exedevPlace)],
});
