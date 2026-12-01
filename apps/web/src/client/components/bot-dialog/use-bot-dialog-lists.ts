import { useMemo } from "react";
import type { ConnectionSummary } from "../../../shared/api/connections";
import type { SkillSummary } from "../../../shared/api/skills";
import { useCapabilities } from "../../queries/capabilities";
import { useConnections } from "../../queries/connections";
import { useGuests } from "../../queries/people";
import { useSkills } from "../../queries/skills";

export function useBotDialogLists(open: boolean) {
  const capabilities = useCapabilities("Failed to load toolkits", { enabled: open }).latest;
  const allConnections = useConnections({ enabled: open }).latest;
  const allSkills = useSkills({ enabled: open }).latest;
  const allGuests = useGuests({ enabled: open }).latest;

  const guests = useMemo(() => allGuests ?? [], [allGuests]);
  const skills = useMemo<SkillSummary[]>(
    () => (allSkills ?? []).map(({ id, name, description }) => ({ id, name, description })),
    [allSkills],
  );
  const connections = useMemo<ConnectionSummary[]>(
    () =>
      (allConnections ?? []).map(({ id, name, status, tools }) => ({
        id,
        name,
        status,
        toolCount: tools.filter((tool) => tool.enabled).length,
      })),
    [allConnections],
  );
  const toolkitsList = useMemo(
    () =>
      (capabilities ?? []).filter(
        (capability) =>
          capability.kind === "toolkit" &&
          !capability.auto &&
          (capability.tools.length > 0 || capability.setupHint),
      ),
    [capabilities],
  );
  const allTools = useMemo(
    () => toolkitsList.flatMap((toolkit) => (toolkit.setupHint ? [] : toolkit.tools)),
    [toolkitsList],
  );

  return { toolkitsList, allTools, connections, skills, guests };
}
