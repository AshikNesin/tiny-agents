import { lazy } from "react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { SettingsCards } from "../../client/lib/web-slots";

const ObservabilitySettings = lazy(() =>
  import("./web/ObservabilitySettings").then((module) => ({
    default: module.ObservabilitySettings,
  })),
);

export const observabilityWeb = defineWebPlugin({
  id: "observability",
  give: [SettingsCards.give({ section: "server", card: ObservabilitySettings })],
});
