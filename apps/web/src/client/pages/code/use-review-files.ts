import { useCallback, useState } from "react";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { errorMessage } from "../../lib/errors";
import { projectsApi } from "../../lib/code/projects";
import { useRefreshOn, useResource } from "../../queries/resource";
import { useSteadyKey } from "../../lib/code/use-live-changes";
import type { ReviewFile } from "../../../shared/api/code";
import { treeOrder } from "./workspace-file";

const scoped = (scope: string) => (scope === "base" ? {} : { scope });

export function useReviewFiles(
  threadId: string,
  scope: string,
  refreshKey: unknown,
  saved = "Saved.",
) {
  const settledKey = useSteadyKey(refreshKey);
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => setReload((n) => n + 1), []);
  const filesKey = ["code", "review-files", threadId, scope];
  const listed = useResource(
    filesKey,
    async () =>
      treeOrder(await projectsApi.reviewFiles({ params: { id: threadId }, query: scoped(scope) })),
    "Could not read the changes.",
    { placeholderData: keepPreviousData },
  );
  const files =
    listed.status === "ready"
      ? listed.data
      : listed.status === "failed"
        ? (listed.last ?? null)
        : null;
  const error = listed.status === "failed" ? listed.loadError : null;
  useRefreshOn(`${String(settledKey)}\u0000${reload}`, listed.refresh);
  const client = useQueryClient();
  const setFiles = (update: (list: ReviewFile[] | undefined) => ReviewFile[] | undefined) =>
    client.setQueryData<ReviewFile[]>(filesKey, update);

  const read = useCallback(
    (path: string) =>
      projectsApi.reviewFile({ params: { id: threadId }, query: { path, ...scoped(scope) } }),
    [threadId, scope],
  );

  return {
    settledKey,
    reload,
    refresh,
    workspace: {
      files,
      error,
      scopeKey: `${threadId}\u0000${scope}`,
      readKey: String(reload),
      read,
      onRefresh: refresh,
      onViewed: (file: ReviewFile, viewed: boolean) => {
        setFiles((list) => list?.map((f) => (f.path === file.path ? { ...f, viewed } : f)));
        projectsApi
          .setViewed({
            params: { id: threadId },
            body: { path: file.path, hash: file.hash, viewed },
          })
          .catch((e: unknown) => {
            toast.error(errorMessage(e, "Could not save that."));
            refresh();
          });
      },
      onSave: async (path: string, original: string, content: string) => {
        await projectsApi.editFile({ params: { id: threadId }, body: { path, original, content } });
        refresh();
        toast.success(saved);
      },
    },
  };
}
