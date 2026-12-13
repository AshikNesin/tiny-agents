import { useMemo } from "react";
import type { ConnectionSummary } from "../../../shared/api/connections";
import type { SkillSummary } from "../../../shared/api/skills";
import { useConnections } from "../../queries/connections";
import { useGuests } from "../../queries/people";
import { useSkills } from "../../queries/skills";

export function useBotDialogLists(open: boolean) {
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

  return { connections, skills, guests };
}
