import { lazy } from "react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { SettingsCards } from "../../client/lib/web-slots";

const AssistantsSettings = lazy(() =>
  import("./web/AssistantsSettings").then((module) => ({ default: module.AssistantsSettings })),
);

export const assistantsWeb = defineWebPlugin({
  id: "assistants",
  give: [SettingsCards.give({ section: "mcp", card: AssistantsSettings })],
});
