import { isQueued } from "../../../shared/task-state";
import { listTasks } from "./tasks.service";
import { viewHome, type TaskViewRuntime } from "./tasks.view";

export type { TasksHost } from "./tasks.host";

const MAX_BRIEFING_TASKS = 5;

export async function listOwnerWaitingTasks(
  rt: TaskViewRuntime,
): Promise<{ needsYou: string[]; updates: string[] }> {
  const home = await viewHome(await listTasks(), rt);
  const needsYou = [...home.tasks, ...home.asks]
    .flatMap((item) => (isQueued(item) && item.ask ? [{ title: item.title, ask: item.ask }] : []))
    .sort((a, b) => a.ask.since.getTime() - b.ask.since.getTime())
    .slice(0, MAX_BRIEFING_TASKS)
    .map((item) => `${item.title}: ${item.ask.summary}`);
  const updates = home.tasks
    .filter((task) => task.unread && task.ask === null)
    .slice(0, MAX_BRIEFING_TASKS)
    .map((task) => task.title);
  return { needsYou, updates };
}
