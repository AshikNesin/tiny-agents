import { createTasksToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../plugins";
import tasksRoutes from "./tasks.routes";
import { taskStore } from "./tasks.store";

export const tasksPlugin: AppPlugin = definePlugin({
  id: "tasks",
  defaults: { bots: ["tasks"], projectBots: ["tasks"] },
  toolsets: () => [createTasksToolkit(taskStore)],
  surface: { routes: tasksRoutes },
});
