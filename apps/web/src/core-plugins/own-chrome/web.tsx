import { lazy } from "react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { SettingsCards } from "../../client/lib/web-slots";
import { OWN_CHROME_PLACE } from "./contract";

const OwnChromeCard = lazy(() =>
  import("./web/OwnChromeCard").then((module) => ({ default: module.OwnChromeCard })),
);

export const ownChromeWeb = defineWebPlugin({
  id: "own-chrome",
  give: [
    SettingsCards.give({ section: "browser", card: OwnChromeCard, browserPlace: OWN_CHROME_PLACE }),
  ],
});
