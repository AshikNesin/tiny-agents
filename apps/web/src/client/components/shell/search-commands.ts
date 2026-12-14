import { CheckSquare, FileText } from "lucide-react";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import type { ArtifactListItem } from "../../../shared/api/artifacts";
import type { Task } from "../../../shared/api/tasks";
import { taskStateLabels } from "../../../shared/task-state";
import { useMemo } from "react";
import { ARTIFACT_ICONS } from "../artifacts/ArtifactCard";
import { useArtifactLibrary } from "../../queries/artifacts";
import { usePaletteTasks } from "../../queries/tasks";

export const artifactPath = (artifactId: string) =>
  `/artifacts?artifact=${encodeURIComponent(artifactId)}`;

const byNewest = <T extends { updatedAt: string }>(a: T, b: T) =>
  b.updatedAt.localeCompare(a.updatedAt);

export function taskGroup(
  tasks: readonly Task[] | undefined,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  if (!tasks?.length) return [];
  const open = tasks.filter((task) => task.state !== "done").sort(byNewest);
  const done = tasks.filter((task) => task.state === "done").sort(byNewest);
  return [
    {
      heading: "Tasks",
      items: [...open, ...done].map((task) => ({
        id: `task-${task.id}`,
        label: task.title,
        icon: CheckSquare,
        description: [task.bot?.name, taskStateLabels[task.state].label]
          .filter(Boolean)
          .join(" · "),
        keywords: task.description ? [task.description.slice(0, 200)] : [],
        onSelect: () => navigate(`/tasks/${task.id}`),
      })),
    },
  ];
}

export function artifactGroup(
  artifacts: readonly ArtifactListItem[] | undefined,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  if (!artifacts?.length) return [];
  return [
    {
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
): CommandGroupEntry[] {
  const tasks = usePaletteTasks(enabled);
  const artifacts = useArtifactLibrary(enabled).latest;
  return useMemo(
    () => [...taskGroup(tasks, navigate), ...artifactGroup(artifacts, navigate)],
    [tasks, artifacts, navigate],
  );
}
