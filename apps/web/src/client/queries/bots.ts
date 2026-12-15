import { botsApi } from "../lib/bots-api";
import { computerBotApi } from "../lib/live-api";
import { useCallback } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import type { BotListEntry, PastChat } from "../../shared/api/bots";
import { RESOURCE_QUERY, useResource } from "./resource";

const PAST_CHATS = ["palette", "past-chats"] as const;

export function usePastChatsByBot(
  bots: readonly Pick<BotListEntry, "id" | "conversationId">[],
  enabled: boolean,
): Record<string, readonly PastChat[]> {
  return useQueries({
    queries: bots.map(({ id, conversationId }) => ({
      queryKey: [...PAST_CHATS, id, conversationId],
      queryFn: async () => (await botsApi.pastChats({ params: { id } })).chats,
      enabled,
      ...RESOURCE_QUERY,
    })),
    combine: (results) =>
      Object.fromEntries(bots.map(({ id }, i) => [id, results[i]?.data ?? []])) as Record<
        string,
        readonly PastChat[]
      >,
  });
}

export function useForgetPastChat(): (botId: string, chatId: string) => void {
  const client = useQueryClient();
  return useCallback(
    (botId, chatId) =>
      client.setQueriesData<readonly PastChat[]>({ queryKey: [...PAST_CHATS, botId] }, (chats) =>
        chats?.filter((chat) => chat.id !== chatId),
      ),
    [client],
  );
}

export const useComputerStatus = (botId: string) =>
  useResource(
    ["bots", "computer", botId],
    () => computerBotApi.status({ params: { id: botId } }),
    "Failed to load the computer",
  );
