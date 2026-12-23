import { lazy } from "react";
import { Globe } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../client/lib/web-slots";

const BrowserPage = lazy(() =>
  import("./web/Browser").then((module) => ({ default: module.BrowserPage })),
);

export const browserWeb = defineWebPlugin({
  id: "browser",
  give: [
    Nav.give({ group: "tools", label: "Browser", icon: Globe, to: "/browser", feature: "browser" }),
    Pages.give({ paths: ["/browser"], page: BrowserPage }),
  ],
});
