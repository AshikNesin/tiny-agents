import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { OwnerPlugins } from "../../shared/api/owner-plugins";
import { ownerPluginsApi } from "../lib/owner-plugins-api";
import { RESOURCE_MUTATION, useResource } from "./resource";

const OWNER_PLUGINS_KEY = ["owner-plugins"] as const;
const POLL_MS = 5_000;

export const useOwnerPlugins = () =>
  useResource(OWNER_PLUGINS_KEY, () => ownerPluginsApi.list(), "Could not load your plugins", {
    refetchInterval: POLL_MS,
  });

export function useOwnerPluginActions() {
  const client = useQueryClient();
  const show = async (loading: Promise<OwnerPlugins>) => {
    const data = await loading;
    client.setQueryData<OwnerPlugins>(OWNER_PLUGINS_KEY, data);
    return data;
  };
  const approve = useMutation({
    mutationFn: ({ id, hash }: { id: string; hash: string }) =>
      show(ownerPluginsApi.approve({ params: { id }, body: { hash } })),
    ...RESOURCE_MUTATION,
  });
  const switchOff = useMutation({
    mutationFn: (id: string) => show(ownerPluginsApi.switchOff({ params: { id } })),
    ...RESOURCE_MUTATION,
  });
  const undo = useMutation({
    mutationFn: (id: string) => show(ownerPluginsApi.undo({ params: { id } })),
    ...RESOURCE_MUTATION,
  });
  const remove = useMutation({
    mutationFn: (id: string) => show(ownerPluginsApi.remove({ params: { id } })),
    ...RESOURCE_MUTATION,
  });
  return { approve, switchOff, undo, remove };
}
