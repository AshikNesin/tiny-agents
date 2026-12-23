import { useMutation, useQueryClient } from "@tanstack/react-query";
import { artifactsApi } from "./artifacts-api";
import { RESOURCE_MUTATION, useResource } from "../../../client/queries/resource";

export const useArtifactLibrary = (enabled = true) =>
  useResource(["artifacts", "library"], () => artifactsApi.list(), "Failed to load artifacts", {
    enabled,
  });

export const useArtifact = (botId: string, artifactId: string) =>
  useResource(
    ["artifacts", botId, artifactId],
    () => artifactsApi.detail({ params: { id: botId, artifactId } }),
    "Failed to load the artifact",
  );

export const useArtifactVersion = (botId: string, artifactId: string, seq: number) =>
  useResource(
    ["artifacts", botId, artifactId, "version", seq],
    () => artifactsApi.version({ params: { id: botId, artifactId, seq } }),
    "Failed to load this version",
    { staleTime: Infinity, gcTime: 5 * 60_000, enabled: seq > 0 },
  );

export function useSaveArtifact(botId: string, artifactId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { baseSeq: number; content: string }) =>
      artifactsApi.save({ params: { id: botId, artifactId }, body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["artifacts"] }),
    ...RESOURCE_MUTATION,
  });
}

export function useRestoreArtifact(botId: string, artifactId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (seq: number) =>
      artifactsApi.restore({ params: { id: botId, artifactId }, body: { seq } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["artifacts"] }),
    ...RESOURCE_MUTATION,
  });
}
