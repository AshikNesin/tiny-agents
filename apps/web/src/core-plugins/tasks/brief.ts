import type { TaskOrigin, TaskPhase } from "../../shared/task-state";

interface BriefTask {
  phase: TaskPhase;
  origin: TaskOrigin;
  unread: boolean;
  bot: unknown;
  completedAt: Date | string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function briefOf(tasks: readonly BriefTask[], needsYou: number, now: number): string {
  const open = tasks.filter((task) => task.phase !== "done");
  const updates = open.filter((task) => task.unread).length;
  const ideas = open.filter((task) => task.origin === "suggestion" && task.phase === "todo").length;
  const watches = open.filter((task) => task.origin === "watch").length;
  const parked = open.filter((task) => task.phase === "waiting" && task.origin !== "watch").length;
  const finished = tasks.filter(
    (task) =>
      task.phase === "done" &&
      task.bot !== null &&
      task.completedAt !== null &&
      now - new Date(task.completedAt).getTime() < DAY_MS,
  ).length;
  const parts = [
    finished > 0 ? `${finished} finished in the last day` : "",
    needsYou === 1 ? "1 needs you" : "",
    needsYou > 1 ? `${needsYou} need you` : "",
    updates === 1 ? "1 new update" : updates > 1 ? `${updates} new updates` : "",
    ideas === 1 ? "1 idea from your bots" : ideas > 1 ? `${ideas} ideas from your bots` : "",
    parked > 0 ? `${parked} waiting on someone else` : "",
    watches === 1 ? "1 watch" : watches > 1 ? `${watches} watches` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}
