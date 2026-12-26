import { lazy } from "react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { ChatHeaderActions, SettingsCards, ShellBars } from "../../client/lib/web-slots";

const CallBar = lazy(() => import("./web/CallBar").then((module) => ({ default: module.CallBar })));

const CallButton = lazy(() =>
  import("./web/CallButton").then((module) => ({ default: module.CallButton })),
);

const CallsSettings = lazy(() =>
  import("./web/CallsSettings").then((module) => ({ default: module.CallsSettings })),
);

export const callsWeb = defineWebPlugin({
  id: "calls",
  give: [
    ShellBars.give({ card: CallBar }),
    ChatHeaderActions.give({ card: CallButton }),
    SettingsCards.give({ section: "features", card: CallsSettings }),
  ],
});
