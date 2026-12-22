import { lazy } from "react";
import { Plug } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { LibraryNav, Pages } from "../../lib/web-slots";

const ConnectionsPage = lazy(() =>
  import("./Connections").then((module) => ({ default: module.ConnectionsPage })),
);

export const connectionsWeb = defineWebPlugin({
  id: "connections",
  give: [
    LibraryNav.give({ label: "Connections", icon: Plug, to: "/connections" }),
    Pages.give({
      paths: ["/connections", "/connections/:id", "/connections/:id/tools/:tool"],
      page: ConnectionsPage,
    }),
  ],
});
