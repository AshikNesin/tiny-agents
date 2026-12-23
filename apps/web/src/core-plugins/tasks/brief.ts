import type { TaskOrigin, TaskState } from "../../shared/task-state";

interface BriefTask {
  state: TaskState;
  origin: TaskOrigin;
  bot: unknown;
  completedAt: Date | string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function briefOf(tasks: readonly BriefTask[], now: number, waitsOutsideTasks = 0): string {
  const count = (state: TaskState) => tasks.filter((task) => task.state === state).length;
  const needsYou = count("needs_you") + waitsOutsideTasks;
  const watches = tasks.filter((task) => task.origin === "watch" && task.state !== "done").length;
  const parked = tasks.filter((task) => task.state === "waiting" && task.origin !== "watch").length;
  const finished = tasks.filter(
    (task) =>
      task.state === "done" &&
      task.bot !== null &&
      task.completedAt !== null &&
      now - new Date(task.completedAt).getTime() < DAY_MS,
  ).length;
  const parts = [
    finished > 0 ? `${finished} finished in the last day` : "",
    needsYou === 1 ? "1 needs you" : "",
    needsYou > 1 ? `${needsYou} need you` : "",
    count("review") > 0 ? `${count("review")} ready for review` : "",
    count("suggested") > 0 ? `${count("suggested")} suggested` : "",
    parked > 0 ? `${parked} waiting on someone else` : "",
    watches === 1 ? "1 watch" : watches > 1 ? `${watches} watches` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}
