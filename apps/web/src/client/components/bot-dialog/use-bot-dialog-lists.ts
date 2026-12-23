import { useMemo } from "react";
import type { ConnectionSummary } from "../../../plugins/connections/contract";
import type { SkillSummary } from "../../../plugins/skills/contract";
import { useConnections } from "../../../plugins/connections/web/public";
import { useGuests } from "../../queries/people";
import { useSkills } from "../../../plugins/skills/web/public";

export function useBotDialogLists(open: boolean) {
  const allConnections = useConnections({ enabled: open }).latest;
  const allSkills = useSkills({ enabled: open }).latest;
  const allGuests = useGuests({ enabled: open }).latest;

  const guests = useMemo(() => allGuests ?? [], [allGuests]);
  const skills = useMemo<SkillSummary[]>(
    () =>
      (allSkills ?? []).map(({ id, name, description, allBots }) => ({
        id,
        name,
        description,
        allBots,
      })),
    [allSkills],
  );
  const connections = useMemo<ConnectionSummary[]>(
    () =>
      (allConnections ?? []).map(({ id, name, status, error, allBots, tools }) => ({
        id,
        name,
        status,
        error,
        allBots,
        toolCount: tools.filter((tool) => tool.enabled).length,
      })),
    [allConnections],
  );

  return {
    connections,
    skills,
    guests,
    connectionsLoaded: allConnections !== undefined,
    skillsLoaded: allSkills !== undefined,
  };
}

export function everyBotIds(items: readonly { id: string; allBots: boolean }[]): string[] {
  return items.filter((item) => item.allBots).map((item) => item.id);
}
