import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { SandboxPlaces } from "../sandbox/sandbox-place";
import { localSandboxPlace } from "./local-sandbox.place";

export const localSandboxPlugin: AppPlugin = definePlugin({
  id: "local-sandbox",
  give: [SandboxPlaces.give(localSandboxPlace)],
});
