import { useCallback } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { codeKeys } from "./keys";

const writeKeys = (threadId: string): QueryKey[] => [
  codeKeys.reviewFiles(threadId),
  codeKeys.checkpoints(threadId),
  codeKeys.threadPulls(threadId),
];

export function useThreadWrote(threadId: string): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(async () => {
    await Promise.all(
      writeKeys(threadId).map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  }, [client, threadId]);
}
