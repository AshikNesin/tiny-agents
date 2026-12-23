import { lazy } from "react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { SettingsCards } from "../../client/lib/web-slots";

const T3CodeSettings = lazy(() =>
  import("./web/T3CodeSettings").then((module) => ({ default: module.T3CodeSettings })),
);

export const t3codeWeb = defineWebPlugin({
  id: "t3code",
  give: [SettingsCards.give({ section: "mcp", card: T3CodeSettings })],
});
