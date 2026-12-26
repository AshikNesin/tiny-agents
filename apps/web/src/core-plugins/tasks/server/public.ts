import { listTasks } from "./tasks.service";
import { viewTasks, type TaskViewRuntime } from "./tasks.view";

export type { TasksHost } from "./tasks.host";

const MAX_BRIEFING_TASKS = 5;

export async function listOwnerWaitingTasks(
  rt: TaskViewRuntime,
): Promise<{ needsYou: string[]; readyForReview: string[] }> {
  const tasks = await viewTasks(await listTasks(), rt);
  const needsYou = tasks
    .filter((task) => task.state === "needs_you")
    .slice(0, MAX_BRIEFING_TASKS)
    .map((task) => task.title);
  const readyForReview = tasks
    .filter((task) => task.state === "review")
    .slice(0, MAX_BRIEFING_TASKS)
    .map((task) => task.title);
  return { needsYou, readyForReview };
}
