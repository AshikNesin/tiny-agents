import { lazy } from "react";
import { SquareTerminal } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../client/lib/web-slots";

const TerminalPage = lazy(() =>
  import("./web/Terminal").then((module) => ({ default: module.TerminalPage })),
);

export const terminalWeb = defineWebPlugin({
  id: "terminal",
  give: [
    Nav.give({
      group: "tools",
      label: "Terminal",
      icon: SquareTerminal,
      to: "/terminal",
      feature: "sandbox",
    }),
    Pages.give({ paths: ["/terminal"], page: TerminalPage }),
  ],
});
