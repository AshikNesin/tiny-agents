import { createSkillsCapability } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import skillsRoutes from "./skills.routes";
import { skillStore } from "./skills.store";

export const skillsPlugin: AppPlugin = definePlugin({
  id: "skills",
  defaults: { bots: ["skills"], projectBots: ["skills"] },
  toolsets: () => [createSkillsCapability(skillStore)],
  surface: { routes: skillsRoutes },
});
