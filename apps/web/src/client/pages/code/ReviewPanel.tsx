import { useState } from "react";
import { ChevronDown, FileDiff as FileDiffIcon } from "lucide-react";
import { toast } from "sonner";
import { Button, EmptyState } from "@groot/ui";
import { useConfirm } from "@groot/ui/primitives";
import { SearchSelect } from "@groot/ui/search-select";
import { errorMessage } from "../../lib/errors";
import { projectsApi } from "../../lib/code/projects";
import { useResource } from "../../queries/resource";
import { codeKeys } from "../../lib/code/keys";
import type { CheckpointView } from "../../../shared/api/code";
import { DiffWorkspace } from "./DiffWorkspace";
import { useReviewFiles } from "./use-review-files";

export function ReviewPanel({
  threadId,
  baseBranch,
  editable = false,
}: {
  threadId: string;
  baseBranch: string;
  editable?: boolean;
}) {
  const confirm = useConfirm();
  const [scope, setScope] = useState("base");
  const worktreeScope = scope === "base";
  const { refresh, workspace } = useReviewFiles(threadId, scope);
  const checkpointList = useResource(
    codeKeys.checkpoints(threadId),
    () => projectsApi.checkpoints({ params: { id: threadId } }),
    "",
  );
  const checkpoints = checkpointList.latest ?? [];
  const checkpoint = checkpoints.find((c) => c.id === scope);

  const revert = async () => {
    if (!checkpoint) return;
    const ok = await confirm({
      title: `Revert the files to turn ${checkpoint.seq}?`,
      description:
        "The worktree's files go back to how they were after that turn, as uncommitted changes. Commits stay; the current state is kept as a checkpoint you can return to.",
      confirmLabel: "Revert",
    });
    if (!ok) return;
    try {
      await projectsApi.revert({ params: { id: threadId, cp: checkpoint.id } });
      toast.success(`Files are back to turn ${checkpoint.seq}.`);
      setScope("base");
      refresh();
    } catch (e) {
      toast.error(errorMessage(e, "Could not revert."));
    }
  };

  const scopeLabel = (c: CheckpointView) =>
    c.reason === "start"
      ? "Start of the thread"
      : c.reason === "before_revert"
        ? `Before a revert (${c.seq})`
        : `Turn ${c.seq}`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <DiffWorkspace
        {...workspace}
        onViewed={worktreeScope ? workspace.onViewed : undefined}
        canEdit={editable && worktreeScope ? () => true : undefined}
        scope={
          <SearchSelect
            label="Changes to show"
            value={scope}
            onValueChange={setScope}
            options={[
              {
                value: "base",
                label: `Since ${baseBranch}`,
                description: "Everything, committed or not",
              },
              ...checkpoints.map((c) => ({
                value: c.id,
                label: scopeLabel(c),
                description:
                  c.reason === "start"
                    ? "The files as the agent first saw them"
                    : `What it changed · on ${c.headSha.slice(0, 7)}`,
                group: "Turns",
              })),
            ]}
            triggerClassName="text-foreground max-w-full text-[13px]"
            data-testid="code-review-scope"
          >
            <span className="min-w-0 flex-1 truncate text-left">
              {checkpoint ? scopeLabel(checkpoint) : `Since ${baseBranch}`}
            </span>
            <ChevronDown className="opacity-50" />
          </SearchSelect>
        }
        actions={
          checkpoint && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void revert()}
              className="text-muted-foreground"
              data-testid="code-revert"
            >
              Revert to here
            </Button>
          )
        }
        empty={
          <EmptyState
            icon={FileDiffIcon}
            title="No changes"
            description={`Nothing differs from ${baseBranch} yet.`}
          />
        }
      />
    </div>
  );
}
