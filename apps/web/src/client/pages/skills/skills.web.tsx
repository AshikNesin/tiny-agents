import { lazy } from "react";
import { Sparkles } from "lucide-react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { LibraryNav, Pages } from "../../lib/web-slots";

const SkillsPage = lazy(() =>
  import("./Skills").then((module) => ({ default: module.SkillsPage })),
);

export const skillsWeb = defineWebPlugin({
  id: "skills",
  give: [
    LibraryNav.give({ label: "Skills", icon: Sparkles, to: "/skills" }),
    Pages.give({ paths: ["/skills", "/skills/:id"], page: SkillsPage }),
  ],
});
