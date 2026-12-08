import { definePlugin } from "@tiny-agents/plugin";
import { instaboxPlace } from "./place";

export const instaboxPlugin = definePlugin<
  unknown,
  { sandboxPlace: typeof instaboxPlace },
  unknown,
  never
>({
  id: "instabox-sandbox",
  surface: { sandboxPlace: instaboxPlace },
});
