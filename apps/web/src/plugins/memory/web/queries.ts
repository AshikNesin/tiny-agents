import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BotListEntry } from "../../../shared/api/bots";
import type { MemoryPageSaveBody, MemoryPagesResponse } from "../contract";
import { botsApi } from "../../../client/lib/bots-api";
import { memoriesApi } from "./memories-api";
import { useBotsStore } from "../../../client/store/bots";
import { RESOURCE_MUTATION, RESOURCE_QUERY, useResource } from "../../../client/queries/resource";

const memoryEnabledKey = (botId: string) => ["memory", "enabled", botId] as const;

export const useMemoryPages = () =>
  useResource(
    ["memory", "pages"],
    async (): Promise<{ bots: BotListEntry[]; pages: MemoryPagesResponse }> => {
      const [bots, pages] = await Promise.all([
        useBotsStore.getState().loadBots(),
        memoriesApi.listPages(),
      ]);
      return { bots, pages };
    },
    "Failed to load memories",
  );

export function useMemoryPageRevisions(pageId: string | null) {
  return useQuery({
    queryKey: ["memory", "revisions", pageId],
    queryFn: () => memoriesApi.listRevisions({ params: { id: pageId! } }),
    enabled: pageId !== null,
    ...RESOURCE_QUERY,
  });
}

export function useMemoryEnabled(bots: BotListEntry[]): Record<string, boolean | undefined> {
  return useQueries({
    queries: bots.map((bot) => ({
      queryKey: memoryEnabledKey(bot.id),
      queryFn: () => botsApi.get({ params: { id: bot.id } }).then((full) => full.memoryEnabled),
      ...RESOURCE_QUERY,
      staleTime: Infinity,
    })),
    combine: (results) =>
      Object.fromEntries(bots.map((bot, i) => [bot.id, results[i]?.data])) as Record<
        string,
        boolean | undefined
      >,
  });
}

export function useSetMemoryEnabled() {
  const client = useQueryClient();
  return (botId: string, on: boolean) => client.setQueryData(memoryEnabledKey(botId), on);
}

export function useMemoryPageMutations() {
  const savePage = useMutation({
    mutationFn: (body: MemoryPageSaveBody) => memoriesApi.savePage({ body }),
    ...RESOURCE_MUTATION,
  });
  const deletePage = useMutation({
    mutationFn: (id: string) => memoriesApi.deletePage({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const undoPage = useMutation({
    mutationFn: (id: string) => memoriesApi.undoPage({ params: { id } }),
    ...RESOURCE_MUTATION,
  });
  const dreamBot = useMutation({
    mutationFn: (botId: string) => memoriesApi.dreamBot({ params: { id: botId } }),
    ...RESOURCE_MUTATION,
  });
  const setEnabled = useMutation({
    mutationFn: ({ botId, on }: { botId: string; on: boolean }) =>
      botsApi.update({ params: { id: botId }, body: { memoryEnabled: on } }),
    ...RESOURCE_MUTATION,
  });
  return { savePage, deletePage, undoPage, dreamBot, setEnabled };
}
