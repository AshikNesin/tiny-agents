import { useMemo } from "react";
import { AlertCircle, CheckSquare, FileText } from "lucide-react";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import type { ArtifactListItem } from "../../../core-plugins/artifacts/contract";
import type { BotListEntry } from "../../../shared/api/bots";
import type { Task } from "../../../core-plugins/tasks/contract";
import { taskStateLabels } from "../../../shared/task-state";
import { botLine } from "../../../core-plugins/tasks/web/public";
import { ARTIFACT_ICONS } from "../../../core-plugins/artifacts/web/public";
import { useArtifactLibrary } from "../../../core-plugins/artifacts/web/public";
import { usePaletteTasks } from "../../../core-plugins/tasks/web/public";

const artifactPath = (artifactId: string) =>
  `/artifacts?artifact=${encodeURIComponent(artifactId)}`;

const byNewest = <T extends { updatedAt: string }>(a: T, b: T) =>
  b.updatedAt.localeCompare(a.updatedAt);

function needsYouGroup(
  tasks: readonly Task[] | undefined,
  bots: readonly BotListEntry[],
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  const waitingTasks = (tasks ?? [])
    .filter((task) => task.state === "needs_you")
    .sort(byNewest)
    .map((task) => ({
      id: `task-${task.id}`,
      label: task.title,
      icon: AlertCircle,
      action: "Open task",
      description: [task.bot?.name, taskStateLabels[task.state].label].filter(Boolean).join(" · "),
      keywords: [
        "needs you",
        "waiting",
        "approval",
        ...(task.description ? [task.description.slice(0, 200)] : []),
      ],
      onSelect: () => navigate(`/tasks/${task.id}`),
    }));

  const waitingBots = bots
    .filter((bot) => (bot.approvals ?? 0) + (bot.questions ?? 0) > 0)
    .map((bot) => ({
      id: `needs-you-bot-${bot.id}`,
      label: bot.name,
      icon: AlertCircle,
      action: `Open ${bot.name}`,
      description: botLine(bot),
      keywords: ["needs you", "waiting", "approval", bot.name],
      onSelect: () => navigate(`/chats/${bot.id}`),
    }));

  const items = [...waitingTasks, ...waitingBots];
  return items.length === 0 ? [] : [{ id: "needs-you", heading: "Needs you", items }];
}

function taskGroup(
  tasks: readonly Task[] | undefined,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  if (!tasks?.length) return [];
  const open = tasks
    .filter((task) => task.state !== "done" && task.state !== "needs_you")
    .sort(byNewest);
  const done = tasks.filter((task) => task.state === "done").sort(byNewest);
  const all = [...open, ...done];
  if (all.length === 0) return [];
  return [
    {
      id: "tasks",
      heading: "Tasks",
      items: all.map((task) => ({
        id: `task-${task.id}`,
        label: task.title,
        icon: CheckSquare,
        action: "Open task",
        description: [task.bot?.name, taskStateLabels[task.state].label]
          .filter(Boolean)
          .join(" · "),
        keywords: task.description ? [task.description.slice(0, 200)] : [],
        onSelect: () => navigate(`/tasks/${task.id}`),
      })),
    },
  ];
}

function artifactGroup(
  artifacts: readonly ArtifactListItem[] | undefined,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  if (!artifacts?.length) return [];
  return [
    {
      id: "artifacts",
      heading: "Artifacts",
      items: artifacts.map((artifact) => ({
        id: `artifact-${artifact.id}`,
        label: artifact.title,
        icon: ARTIFACT_ICONS[artifact.kind] ?? FileText,
        description: `${artifact.botName} · ${artifact.name}`,
        keywords: [artifact.name],
        onSelect: () => navigate(artifactPath(artifact.id)),
      })),
    },
  ];
}

export function useSearchCommandGroups(
  enabled: boolean,
  navigate: (to: string) => void,
  bots: readonly BotListEntry[] = [],
): { needsYou: CommandGroupEntry[]; rest: CommandGroupEntry[] } {
  const tasks = usePaletteTasks(enabled);
  const artifacts = useArtifactLibrary(enabled).latest;
  return useMemo(
    () => ({
      needsYou: enabled ? needsYouGroup(tasks, bots, navigate) : [],
      rest: [...taskGroup(tasks, navigate), ...artifactGroup(artifacts, navigate)],
    }),
    [enabled, tasks, bots, artifacts, navigate],
  );
}
