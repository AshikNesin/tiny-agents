import { useMemo } from "react";
import { AlertCircle, CheckSquare, FileText } from "lucide-react";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import type { ArtifactListItem } from "../../../core-plugins/artifacts/contract";
import type { Task, TaskHome } from "../../../core-plugins/tasks/contract";
import { isQueued, taskPhaseLabels } from "../../../shared/task-state";
import { ARTIFACT_ICONS } from "../../../core-plugins/artifacts/web/public";
import { useArtifactLibrary } from "../../../core-plugins/artifacts/web/public";
import { usePaletteTasks } from "../../../core-plugins/tasks/web/public";

const artifactPath = (artifactId: string) =>
  `/artifacts?artifact=${encodeURIComponent(artifactId)}`;

const byNewest = <T extends { updatedAt: string }>(a: T, b: T) =>
  b.updatedAt.localeCompare(a.updatedAt);

function needsYouGroup(
  home: TaskHome | undefined,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  const waitingTasks = (home?.tasks ?? [])
    .filter(isQueued)
    .sort(byNewest)
    .map((task) => ({
      id: `task-${task.id}`,
      label: task.title,
      icon: AlertCircle,
      action: "Open task",
      description: [task.bot?.name, task.ask?.summary].filter(Boolean).join(" · "),
      keywords: [
        "needs you",
        "waiting",
        "approval",
        ...(task.description ? [task.description.slice(0, 200)] : []),
      ],
      onSelect: () => navigate(`/tasks/${task.id}`),
    }));

  const waitingElsewhere = (home?.asks ?? []).filter(isQueued).flatMap((ask) => {
    const to =
      ask.kind === "chat"
        ? `/chats/${ask.bot.id}`
        : ask.kind === "t3code_sign_in"
          ? "/settings/mcp"
          : "/tasks";
    return [
      {
        id: `needs-you-${ask.key}`,
        label: ask.title,
        icon: AlertCircle,
        action: ask.kind === "chat" ? `Open ${ask.bot.name}` : "Open",
        description: ask.ask.summary,
        keywords: ["needs you", "waiting", ask.title],
        onSelect: () => navigate(to),
      },
    ];
  });

  const items = [...waitingTasks, ...waitingElsewhere];
  return items.length === 0 ? [] : [{ id: "needs-you", heading: "Needs you", items }];
}

function taskGroup(
  tasks: readonly Task[] | undefined,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  if (!tasks?.length) return [];
  const open = tasks.filter((task) => task.phase !== "done" && !isQueued(task)).sort(byNewest);
  const done = tasks.filter((task) => task.phase === "done").sort(byNewest);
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
        description: [task.bot?.name, taskPhaseLabels[task.phase].label]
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
): { needsYou: CommandGroupEntry[]; rest: CommandGroupEntry[] } {
  const home = usePaletteTasks(enabled);
  const artifacts = useArtifactLibrary(enabled).latest;
  return useMemo(
    () => ({
      needsYou: enabled ? needsYouGroup(home, navigate) : [],
      rest: [...taskGroup(home?.tasks, navigate), ...artifactGroup(artifacts, navigate)],
    }),
    [enabled, home, artifacts, navigate],
  );
}
