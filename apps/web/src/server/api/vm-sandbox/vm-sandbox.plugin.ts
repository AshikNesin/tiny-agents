import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { SandboxPlaces } from "../sandbox/sandbox-place";
import { vmPlace } from "./vm-sandbox.place";

export const vmSandboxPlugin: AppPlugin = definePlugin({
  id: "vm-sandbox",
  give: [SandboxPlaces.give(vmPlace)],
});
