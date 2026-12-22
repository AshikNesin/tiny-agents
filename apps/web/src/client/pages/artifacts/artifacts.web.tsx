import { lazy } from "react";
import { Layers } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../lib/web-slots";

const ArtifactsPage = lazy(() =>
  import("./Artifacts").then((module) => ({ default: module.ArtifactsPage })),
);

export const artifactsWeb = defineWebPlugin({
  id: "artifacts",
  give: [
    Nav.give({ group: "primary", label: "Artifacts", icon: Layers, to: "/artifacts" }),
    Pages.give({ paths: ["/artifacts"], page: ArtifactsPage }),
  ],
});
