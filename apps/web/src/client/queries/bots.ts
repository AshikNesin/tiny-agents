import { botsApi } from "../lib/bots-api";
import { computerBotApi } from "../lib/live-api";
import { useQueries } from "@tanstack/react-query";
import type { PastChat } from "../../shared/api/bots";
import { RESOURCE_QUERY, useResource } from "./resource";

export function usePastChatsByBot(
  botIds: readonly string[],
  enabled: boolean,
): Record<string, readonly PastChat[]> {
  return useQueries({
    queries: botIds.map((id) => ({
      queryKey: ["palette", "past-chats", id],
      queryFn: async () => (await botsApi.pastChats({ params: { id } })).chats,
      enabled,
      ...RESOURCE_QUERY,
    })),
    combine: (results) =>
      Object.fromEntries(botIds.map((id, i) => [id, results[i]?.data ?? []])) as Record<
        string,
        readonly PastChat[]
      >,
  });
}

export const useComputerStatus = (botId: string) =>
  useResource(
    ["bots", "computer", botId],
    () => computerBotApi.status({ params: { id: botId } }),
    "Failed to load the computer",
  );
