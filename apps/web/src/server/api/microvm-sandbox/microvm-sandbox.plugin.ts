import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { SandboxPlaces } from "../sandbox/sandbox-place";
import { microvmPlace } from "./microvm-sandbox.place";

export const microvmSandboxPlugin: AppPlugin = definePlugin({
  id: "microvm-sandbox",
  give: [SandboxPlaces.give(microvmPlace)],
});
