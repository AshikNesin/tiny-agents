import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { SandboxPlaces } from "../sandbox/sandbox-place";
import { exedevPlace } from "./exedev-sandbox.place";

export const exedevSandboxPlugin: AppPlugin = definePlugin({
  id: "exedev-sandbox",
  give: [SandboxPlaces.give(exedevPlace)],
});
