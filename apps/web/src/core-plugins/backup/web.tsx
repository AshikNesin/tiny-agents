import { lazy } from "react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { SettingsCards } from "../../client/lib/web-slots";

const BackupSettings = lazy(() =>
  import("./web/BackupSettings").then((module) => ({ default: module.BackupSettings })),
);

export const backupWeb = defineWebPlugin({
  id: "backup",
  give: [SettingsCards.give({ section: "server", card: BackupSettings })],
});
