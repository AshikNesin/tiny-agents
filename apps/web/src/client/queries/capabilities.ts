import { botsApi } from "../lib/bots-api";
import { useResource } from "./resource";

export const useCapabilities = (fallback: string) =>
  useResource(
    ["capabilities"],
    async () => (await botsApi.capabilities()).capabilities ?? [],
    fallback,
    { staleTime: Infinity, gcTime: Infinity },
  );
