import { lazy } from "react";
import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { Pages } from "../../client/lib/web-slots";

const Tasks = lazy(() => import("./web/Tasks").then((module) => ({ default: module.Tasks })));
const TaskPage = lazy(() =>
  import("./web/TaskPage").then((module) => ({ default: module.TaskPage })),
);

export const tasksWeb = defineWebPlugin({
  id: "tasks",
  give: [
    Pages.give({ paths: ["/tasks"], page: Tasks }),
    Pages.give({ paths: ["/tasks/:id"], page: TaskPage }),
  ],
});
