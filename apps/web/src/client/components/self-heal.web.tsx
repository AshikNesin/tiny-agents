import { lazy } from "react";
import { Bandage } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { SettingsSections } from "../lib/web-slots";

const SelfHealSettings = lazy(() =>
  import("./SelfHealSettings").then((module) => ({ default: module.SelfHealSettings })),
);

export const selfHealWeb = defineWebPlugin({
  id: "self-heal",
  give: [
    SettingsSections.give({
      id: "self-heal",
      label: "Self-heal",
      group: "System",
      icon: Bandage,
      description: "Errors the app found in its own logs, and the fixes it asked for.",
      keywords: ["errors", "bugs", "failures", "fix", "repair", "incidents", "crash", "logs"],
      card: SelfHealSettings,
      before: "server",
    }),
  ],
});
