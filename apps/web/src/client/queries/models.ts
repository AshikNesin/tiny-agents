import { useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  Account,
  AccountConnectionBody,
  AccountCreateBody,
  AccountPatchBody,
  ModelAddBody,
  DetectableEndpoint,
  ModelPatchBody,
  ModelTestBody,
  RolesBody,
} from "../../shared/api/models";
import { modelsApi } from "../lib/models-api";
import { useBotsStore } from "../store/bots";
import { RESOURCE_MUTATION, useResource, useSecretMutation } from "./resource";

const SETTINGS = ["models", "settings"] as const;

export const useModelSettings = () =>
  useResource(
    SETTINGS,
    async () => {
      const [{ accounts, templates }, { roles }] = await Promise.all([
        modelsApi.accounts(),
        modelsApi.roles(),
      ]);
      return { accounts, templates, roles };
    },
    "Couldn't load models",
  );

export const useTailnetGateway = (enabled: boolean) =>
  useResource(
    ["models", "tailnet-gateway"],
    () => modelsApi.tailnetGateway(),
    "Couldn't search the tailnet",
    { enabled, staleTime: 60_000 },
  );

function useModelsChanged(): () => void {
  const client = useQueryClient();
  const loadModels = useBotsStore((s) => s.loadModels);
  return useCallback(() => {
    void client.invalidateQueries({ queryKey: SETTINGS });
    void loadModels();
  }, [client, loadModels]);
}

export function useModelMutations() {
  const onSuccess = useModelsChanged();
  const create = useSecretMutation(
    (input: AccountCreateBody) => modelsApi.create({ body: input }),
    { onSuccess },
  );
  const updateConnection = useSecretMutation(
    (vars: { id: string; input: AccountConnectionBody }) =>
      modelsApi.updateConnection({ params: { id: vars.id }, body: vars.input }),
    { onSuccess },
  );
  const patch = useMutation({
    mutationFn: (vars: { account: Account; input: AccountPatchBody }) =>
      modelsApi.patch({
        params: { id: vars.account.id },
        body: vars.input,
        headers: { "If-Match": String(vars.account.version) },
      }),
    onSuccess,
    ...RESOURCE_MUTATION,
  });
  const remove = useMutation({
    mutationFn: (vars: { id: string; moveTo: string | undefined }) =>
      modelsApi.remove({ params: { id: vars.id }, query: { moveTo: vars.moveTo } }),
    onSuccess,
    ...RESOURCE_MUTATION,
  });
  const addModel = useMutation({
    mutationFn: (vars: { accountId: string; input: ModelAddBody }) =>
      modelsApi.addModel({ params: { id: vars.accountId }, body: vars.input }),
    onSuccess,
    ...RESOURCE_MUTATION,
  });
  const patchModel = useMutation({
    mutationFn: (vars: { id: string; input: ModelPatchBody }) =>
      modelsApi.patchModel({ params: { id: vars.id }, body: vars.input }),
    onSuccess,
    ...RESOURCE_MUTATION,
  });
  const removeModel = useMutation({
    mutationFn: (vars: { id: string; moveTo: string | undefined }) =>
      modelsApi.removeModel({ params: { id: vars.id }, query: { moveTo: vars.moveTo } }),
    onSuccess,
    ...RESOURCE_MUTATION,
  });
  const setRoles = useMutation({
    mutationFn: (input: RolesBody) => modelsApi.setRoles({ body: input }),
    onSuccess,
    ...RESOURCE_MUTATION,
  });
  return { create, updateConnection, patch, remove, addModel, patchModel, removeModel, setRoles };
}

export function useModelDiscovery() {
  const onSuccess = useModelsChanged();
  const discover = useSecretMutation((connection: DetectableEndpoint) =>
    modelsApi.discover({ body: connection }),
  );
  const test = useSecretMutation((input: ModelTestBody) => modelsApi.test({ body: input }));
  const available = useMutation({
    mutationFn: (accountId: string) => modelsApi.available({ params: { id: accountId } }),
    ...RESOURCE_MUTATION,
  });
  const refresh = useMutation({
    mutationFn: (accountId: string) => modelsApi.refresh({ params: { id: accountId } }),
    onSuccess,
    ...RESOURCE_MUTATION,
  });
  return { discover, test, available, refresh };
}
