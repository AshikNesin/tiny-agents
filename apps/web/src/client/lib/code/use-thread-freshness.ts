import { useCallback, useEffect, useRef } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { codeKeys } from "./keys";
import { useLiveChanges, useSteadyKey } from "./use-live-changes";
import { useThreadRow } from "./use-thread";

const SEP = "\u0000";

const turnKeys = (threadId: string): QueryKey[] => [codeKeys.threadPulls(threadId)];

const changeKeys = (worktree: string): QueryKey[] => [
  codeKeys.reviewFiles(worktree),
  codeKeys.checkpoints(worktree),
  codeKeys.fileList(worktree),
  codeKeys.changedFiles(worktree),
];

const writeKeys = (threadId: string): QueryKey[] => [
  codeKeys.reviewFiles(threadId),
  codeKeys.checkpoints(threadId),
  codeKeys.threadPulls(threadId),
];

function useInvalidateOn(
  owner: string | null,
  trigger: string,
  keys: (owner: string) => QueryKey[],
): void {
  const client = useQueryClient();
  const seen = useRef({ owner, trigger });
  useEffect(() => {
    const was = seen.current;
    seen.current = { owner, trigger };
    if (!owner || owner !== was.owner || trigger === was.trigger) return;
    for (const queryKey of keys(owner)) void client.invalidateQueries({ queryKey });
  }, [owner, trigger, keys, client]);
}

export interface FreshnessOptions {
  live?: boolean;
  worktree?: string | null;
  version?: string;
}

export function useThreadFreshness(threadId: string | null, options: FreshnessOptions = {}): void {
  const { live = false, version = "" } = options;
  const worktree = options.worktree ?? threadId;
  const { row } = useThreadRow(threadId ?? undefined);
  const changeVersion = useLiveChanges(threadId, live);
  const turn = `${row?.working}:${row?.cursor}:${row?.pr?.loop}`;
  const changes =
    changeVersion === null
      ? `${row?.working}:${row?.cursor}`
      : `live:${changeVersion}:${row?.working}`;
  const settled = useSteadyKey([worktree ?? "", version, changes].join(SEP));
  useInvalidateOn(threadId, turn, turnKeys);
  useInvalidateOn(settled.split(SEP)[0] || null, settled, changeKeys);
}

export function useThreadWrote(threadId: string): () => Promise<void> {
  const client = useQueryClient();
  return useCallback(async () => {
    await Promise.all(
      writeKeys(threadId).map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  }, [client, threadId]);
}
