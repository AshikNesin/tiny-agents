import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Skill,
  SkillCreateBody,
  SkillPreviewBody,
  SkillUpdateBody,
} from "../../shared/api/skills";
import { skillsApi } from "../lib/skills-api";
import { RESOURCE_MUTATION, RESOURCE_QUERY, useResource } from "./resource";

const SKILLS_KEY = ["skills", "list"] as const;
const skillKey = (id: string) => ["skills", "detail", id] as const;
const revisionsKey = (id: string) => ["skills", "revisions", id] as const;

export const useSkills = (options: { enabled?: boolean } = {}) =>
  useResource(SKILLS_KEY, () => skillsApi.list(), "Failed to load skills", options);

export const useSkill = (id: string) =>
  useResource(skillKey(id), () => skillsApi.get({ params: { id } }), "Failed to load skill");

export const useSkillRevisions = (id: string) =>
  useQuery({
    queryKey: revisionsKey(id),
    queryFn: () => skillsApi.revisions({ params: { id } }),
    ...RESOURCE_QUERY,
  });

export function useSetSkill(id: string) {
  const client = useQueryClient();
  return (update: Skill | ((skill: Skill) => Skill)) =>
    client.setQueryData<Skill>(skillKey(id), (current) =>
      typeof update === "function" ? (current ? update(current) : current) : update,
    );
}

export function useSkillMutations() {
  const client = useQueryClient();
  const libraryChanged = () =>
    client.invalidateQueries({ queryKey: SKILLS_KEY, refetchType: "none" });
  const create = useMutation({
    mutationFn: (input: SkillCreateBody) => skillsApi.create({ body: input }),
    onSuccess: libraryChanged,
    ...RESOURCE_MUTATION,
  });
  const historyChanged = (skill: Skill) =>
    client.invalidateQueries({ queryKey: revisionsKey(skill.id) });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: SkillUpdateBody }) =>
      skillsApi.update({ params: { id }, body: input }),
    onSuccess: (skill) => Promise.all([libraryChanged(), historyChanged(skill)]),
    ...RESOURCE_MUTATION,
  });
  const restore = useMutation({
    mutationFn: ({ id, revision }: { id: string; revision: number }) =>
      skillsApi.restore({ params: { id, revision: String(revision) } }),
    onSuccess: (skill) => Promise.all([libraryChanged(), historyChanged(skill)]),
    ...RESOURCE_MUTATION,
  });
  const remove = useMutation({
    mutationFn: (id: string) => skillsApi.remove({ params: { id } }),
    onSuccess: libraryChanged,
    ...RESOURCE_MUTATION,
  });
  const preview = useMutation({
    mutationFn: (input: SkillPreviewBody) => skillsApi.preview({ body: input }),
    ...RESOURCE_MUTATION,
  });
  return { create, update, restore, remove, preview };
}
