import { lazy } from "react";
import { Monitor } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../client/lib/web-slots";

const ComputerPage = lazy(() =>
  import("./web/Computer").then((module) => ({ default: module.ComputerPage })),
);

export const computerWeb = defineWebPlugin({
  id: "computer",
  give: [
    Nav.give({
      group: "tools",
      label: "Computer",
      icon: Monitor,
      to: "/computer",
      feature: "computer",
    }),
    Pages.give({ paths: ["/computer"], page: ComputerPage }),
  ],
});
