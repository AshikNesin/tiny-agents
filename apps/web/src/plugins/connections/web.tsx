import { lazy } from "react";
import { Plug } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../client/lib/web-slots";

const ConnectionsPage = lazy(() =>
  import("./web/Connections").then((module) => ({ default: module.ConnectionsPage })),
);

export const connectionsWeb = defineWebPlugin({
  id: "connections",
  give: [
    Nav.give({ group: "library", label: "Connections", icon: Plug, to: "/connections" }),
    Pages.give({
      paths: ["/connections", "/connections/:id", "/connections/:id/tools/:tool"],
      page: ConnectionsPage,
    }),
  ],
});
