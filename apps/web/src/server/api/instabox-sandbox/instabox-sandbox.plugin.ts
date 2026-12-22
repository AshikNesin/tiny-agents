import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { SandboxPlaces } from "../sandbox/sandbox-place";
import { instaboxPlace } from "./instabox-sandbox.place";

export const instaboxSandboxPlugin: AppPlugin = definePlugin({
  id: "instabox-sandbox",
  give: [SandboxPlaces.give(instaboxPlace)],
});
