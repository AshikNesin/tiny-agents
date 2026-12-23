import { lazy } from "react";
import { SquareCode } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { SettingsSections } from "../../client/lib/web-slots";

const T3CodeSettings = lazy(() =>
  import("./web/T3CodeSettings").then((module) => ({ default: module.T3CodeSettings })),
);

export const t3codeWeb = defineWebPlugin({
  id: "t3code",
  give: [
    SettingsSections.give({
      id: "t3code",
      label: "T3 Code",
      group: "System",
      icon: SquareCode,
      description: "Where coding work is handed: your T3 Code server and its orchestrator thread.",
      keywords: ["t3", "code", "orchestrator", "token", "sign in"],
      card: T3CodeSettings,
      before: "observability",
    }),
  ],
});
