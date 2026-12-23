import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { SandboxPlaces } from "../../server/api/sandbox/sandbox-place";
import { instaboxPlace } from "./server/instabox-sandbox.place";

export const instaboxSandboxPlugin: AppPlugin = definePlugin({
  id: "instabox-sandbox",
  give: [SandboxPlaces.give(instaboxPlace)],
});
