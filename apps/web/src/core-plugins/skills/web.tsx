import { lazy } from "react";
import { Sparkles } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Nav, Pages } from "../../client/lib/web-slots";

const SkillsPage = lazy(() =>
  import("./web/Skills").then((module) => ({ default: module.SkillsPage })),
);

export const skillsWeb = defineWebPlugin({
  id: "skills",
  give: [
    Nav.give({ group: "library", label: "Skills", icon: Sparkles, to: "/skills" }),
    Pages.give({ paths: ["/skills", "/skills/:id"], page: SkillsPage }),
  ],
});
