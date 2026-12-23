import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { OwnerVerdict, SelfHeal, SelfHealSettings } from "../contract";
import { selfHealApi } from "./self-heal-api";
import { RESOURCE_MUTATION, useResource } from "../../../client/queries/resource";

const SELF_HEAL_KEY = ["self-heal"] as const;
const POLL_MS = 30_000;

export const useSelfHeal = () =>
  useResource(SELF_HEAL_KEY, () => selfHealApi.get(), "Could not load self-heal", {
    refetchInterval: POLL_MS,
  });

export function useSelfHealActions() {
  const client = useQueryClient();
  const show = async (loading: Promise<SelfHeal>) => {
    const data = await loading;
    client.setQueryData<SelfHeal>(SELF_HEAL_KEY, data);
    return data;
  };
  const save = useMutation({
    mutationFn: (body: SelfHealSettings) => show(selfHealApi.save({ body })),
    ...RESOURCE_MUTATION,
  });
  const run = useMutation({ mutationFn: () => show(selfHealApi.run()), ...RESOURCE_MUTATION });
  const decide = useMutation({
    mutationFn: ({ id, verdict }: { id: string; verdict: OwnerVerdict }) =>
      show(selfHealApi.verdict({ params: { id }, body: { verdict } })),
    ...RESOURCE_MUTATION,
  });
  const reply = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      show(selfHealApi.reply({ params: { id }, body: { text } })),
    ...RESOURCE_MUTATION,
  });
  return { save, run, decide, reply };
}
