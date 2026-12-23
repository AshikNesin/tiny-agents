import { useRef } from "react";
import { keepPreviousData, useMutation } from "@tanstack/react-query";
import type {
  ValueField,
  VaultItemCreateBody,
  VaultItemUpdateBody,
  VaultLinkBody,
} from "../../../shared/api/vault";
import { vaultApi } from "../../../client/lib/vault-api";
import {
  RESOURCE_MUTATION,
  useResource,
  useSecretMutation,
} from "../../../client/queries/resource";

export function useVaultOverview() {
  const force = useRef(false);
  const resource = useResource(
    ["vault", "overview"],
    () => {
      const refresh = force.current;
      force.current = false;
      return vaultApi.overview({ query: { refresh: refresh ? "1" : undefined } });
    },
    "Failed to load the vault",
  );
  const reload = async (refresh = false) => {
    force.current = refresh;
    await resource.refresh();
  };
  return { ...resource, reload };
}

export const useVaultItem = (handle: string) =>
  useResource(
    ["vault", "item", handle],
    () => vaultApi.detail({ params: { handle } }),
    "Failed to load the item",
    {
      structuralSharing: false,
    },
  );

export const useCredentialRequest = (taskId: number) =>
  useResource(
    ["vault", "request", taskId],
    () => vaultApi.request({ params: { taskId } }),
    "This request is no longer open",
    { placeholderData: keepPreviousData },
  );

export function useVaultMutations() {
  const create = useSecretMutation((input: VaultItemCreateBody) =>
    vaultApi.create({ body: input }),
  );
  const update = useSecretMutation((vars: { handle: string; input: VaultItemUpdateBody }) =>
    vaultApi.update({ params: { handle: vars.handle }, body: vars.input }),
  );
  const submitRequest = useSecretMutation(
    (vars: { taskId: number; values: Record<string, string>; save: boolean }) =>
      vaultApi.submitRequest({
        params: { taskId: vars.taskId },
        body: { values: vars.values, save: vars.save },
      }),
  );
  const link = useMutation({
    mutationFn: (input: VaultLinkBody) => vaultApi.link({ body: input }),
    ...RESOURCE_MUTATION,
  });
  const remove = useMutation({
    mutationFn: (vars: { handle: string; purge: boolean }) =>
      vaultApi.remove({ params: { handle: vars.handle }, query: { purge: vars.purge } }),
    ...RESOURCE_MUTATION,
  });
  const moveToOnePassword = useMutation({
    mutationFn: () => vaultApi.moveToOnePassword(),
    ...RESOURCE_MUTATION,
  });
  const cancelRequest = useMutation({
    mutationFn: (taskId: number) => vaultApi.cancelRequest({ params: { taskId } }),
    ...RESOURCE_MUTATION,
  });
  return { create, update, submitRequest, link, remove, cancelRequest, moveToOnePassword };
}

export const useVaultReveal = () =>
  useSecretMutation((vars: { handle: string; field: ValueField; purpose: "reveal" | "copy" }) =>
    vaultApi.reveal({
      params: { handle: vars.handle },
      body: { field: vars.field, purpose: vars.purpose },
    }),
  );
