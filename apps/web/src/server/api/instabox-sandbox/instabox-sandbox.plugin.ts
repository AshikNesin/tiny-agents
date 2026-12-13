import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import { instaboxPlace } from "./instabox-sandbox.place";

export const instaboxSandboxPlugin: AppPlugin = definePlugin({
  id: "instabox-sandbox",
  surface: { sandboxPlace: instaboxPlace },
});
