import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ObservabilityData, SaveObservabilityBody } from "../../../shared/api/observability";
import { observabilityApi } from "./observability-api";
import { RESOURCE_MUTATION, useResource } from "../../../client/queries/resource";

const OBSERVABILITY_KEY = ["observability"] as const;

export const useObservability = () =>
  useResource(
    OBSERVABILITY_KEY,
    () => observabilityApi.get(),
    "Could not load the log export settings",
  );

export function useObservabilityActions() {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async (body: SaveObservabilityBody) => {
      const data = await observabilityApi.save({ body });
      client.setQueryData<ObservabilityData>(OBSERVABILITY_KEY, data);
      return data;
    },
    ...RESOURCE_MUTATION,
  });
  const test = useMutation({
    mutationFn: (body: SaveObservabilityBody) => observabilityApi.test({ body }),
    ...RESOURCE_MUTATION,
  });
  return { save, test };
}
