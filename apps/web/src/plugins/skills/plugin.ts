import { createSkillsCapability } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import skillsRoutes from "./server/skills.routes";
import { skillStore } from "./server/skills.store";

export const skillsPlugin: AppPlugin = definePlugin({
  id: "skills",
  defaults: { bots: ["skills"] },
  toolsets: () => [createSkillsCapability(skillStore)],
  surface: { routes: skillsRoutes },
});
