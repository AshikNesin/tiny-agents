import { useCallback, useEffect, useMemo } from "react";
import { toast } from "sonner";
import {
  keepPreviousData,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { RESOURCE_MUTATION, RESOURCE_QUERY } from "../../queries/resource";
import { errorMessage } from "../errors";
import { pullsApi } from "../pulls-api";
import { codeKeys } from "./keys";
import type {
  MergeMethod,
  PublishBody,
  ThreadPullsView,
  WorkflowStarted,
} from "../../../shared/api/pulls";
import type { WorkflowName } from "../../../shared/code-status";

const LIVE_MS = 15_000;

interface ThreadPulls {
  view: ThreadPullsView | null;
  error: string | null;
  setView(view: ThreadPullsView): void;
  reload(): Promise<void>;
}

export function useThreadPulls(
  threadId: string,
  options: { fresh?: boolean; live?: boolean; enabled?: boolean } = {},
): ThreadPulls {
  const { fresh = true, live = false, enabled = true } = options;
  const client = useQueryClient();
  const setView = useCallback(
    (next: ThreadPullsView) => {
      client.setQueriesData<ThreadPullsView>({ queryKey: codeKeys.threadPulls(threadId) }, next);
    },
    [client, threadId],
  );
  const query = useQuery({
    queryKey: [...codeKeys.threadPulls(threadId), { fresh }],
    queryFn: async ({ signal }) => {
      const next = await pullsApi.pulls({
        params: { id: threadId },
        query: fresh ? {} : { fresh: "false" },
      });
      if (!signal.aborted) setView(next);
      return next;
    },
    enabled,
    placeholderData: keepPreviousData,
    ...RESOURCE_QUERY,
    refetchInterval: live ? LIVE_MS : false,
  });
  const { refetch } = query;
  useEffect(() => {
    if (!live || !enabled) return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [live, enabled, refetch]);
  const failed = query.isError && query.data === undefined;

  return {
    view: query.data ?? null,
    error: failed ? errorMessage(query.error, "Could not read the PR.") : null,
    setView,
    reload: useCallback(
      () => client.invalidateQueries({ queryKey: [...codeKeys.threadPulls(threadId), { fresh }] }),
      [client, threadId, fresh],
    ),
  };
}

export type PullVerb =
  | "createPull"
  | "pushCommits"
  | "pushBase"
  | "merge"
  | "runWorkflow"
  | "autofix"
  | "yolo"
  | "draft"
  | "link"
  | "unlink";

interface PullAction {
  verb: PullVerb;
  label: string;
  work(): Promise<ThreadPullsView | WorkflowStarted>;
  done?(result: ThreadPullsView | WorkflowStarted): void;
}

const pushed = () => toast.success("Pushed to GitHub");

function viewOf(result: ThreadPullsView | WorkflowStarted): ThreadPullsView {
  return "started" in result ? result.view : result;
}

export function usePullActions(threadId: string) {
  const client = useQueryClient();
  const mutationKey = codeKeys.pullActions(threadId);
  const busy =
    useMutationState({
      filters: { mutationKey, status: "pending" },
      select: (mutation) => (mutation.state.variables as PullAction).verb,
    })[0] ?? null;
  const { mutate } = useMutation({
    mutationKey,
    mutationFn: (action: PullAction) => action.work(),
    onSuccess: (result, action) => {
      client.setQueriesData<ThreadPullsView>(
        { queryKey: codeKeys.threadPulls(threadId) },
        viewOf(result),
      );
      action.done?.(result);
    },
    onError: (error, action) => toast.error(errorMessage(error, `Could not ${action.label}.`)),
    ...RESOURCE_MUTATION,
  });
  const actions = useMemo(() => pullVerbs(threadId, mutate), [threadId, mutate]);
  return { busy, ...actions };
}

function pullVerbs(threadId: string, mutate: (action: PullAction) => void) {
  const params = { id: threadId };
  return {
    createPull: (body: PublishBody) =>
      mutate({
        verb: "createPull",
        label: "create the PR",
        work: () => pullsApi.publish({ params, body }),
        done: pushed,
      }),
    pushCommits: () =>
      mutate({
        verb: "pushCommits",
        label: "commit and push",
        work: () => pullsApi.publish({ params, body: { commit: true } }),
        done: pushed,
      }),
    pushBase: (base: string) =>
      mutate({
        verb: "pushBase",
        label: `push ${base}`,
        work: () => pullsApi.pushBase({ params }),
        done: pushed,
      }),
    merge: (number: number, method?: MergeMethod) =>
      mutate({
        verb: "merge",
        label: "merge",
        work: () => pullsApi.merge({ params, body: method ? { method } : {} }),
        done: () => toast.success(`Merged #${number}`),
      }),
    runWorkflow: (name: WorkflowName) =>
      mutate({
        verb: "runWorkflow",
        label: "start a pass",
        work: () => pullsApi.runWorkflow({ params: { ...params, name } }),
        done: (result) => {
          if (!("started" in result)) return;
          if (result.started) toast.success("Started. The agent works in this thread.");
          else toast.message(result.reason ?? "Nothing to fix.");
        },
      }),
    autofix: (enabled: boolean) =>
      mutate({
        verb: "autofix",
        label: "switch Auto-fix",
        work: () => pullsApi.autofix({ params, body: { enabled } }),
      }),
    yolo: (method: MergeMethod | null) =>
      mutate({
        verb: "yolo",
        label: method ? "arm YOLO Merge" : "call off YOLO Merge",
        work: () =>
          method
            ? pullsApi.yoloMerge({ params, body: { method } })
            : pullsApi.callOffYoloMerge({ params }),
      }),
    draft: (draft: boolean) =>
      mutate({
        verb: "draft",
        label: draft ? "convert it to a draft" : "mark it ready",
        work: () => pullsApi.setDraft({ params, body: { draft } }),
      }),
    link: (number: number) =>
      mutate({
        verb: "link",
        label: "link",
        work: () => pullsApi.link({ params, body: { number } }),
      }),
    unlink: () =>
      mutate({ verb: "unlink", label: "unlink", work: () => pullsApi.unlink({ params }) }),
  };
}
