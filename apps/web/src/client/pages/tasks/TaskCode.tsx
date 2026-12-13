import { Suspense, lazy, useState } from "react";
import { ExternalLink, SquareArrowOutUpRight } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";
import { LoadingSpinner } from "@groot/ui/loading-spinner";
import { useProjects } from "../../lib/code/projects";
import { useThreadRow } from "../../lib/code/use-thread";
import { PullPanel } from "../code/PullPanel";
import { ThreadView } from "../code/ThreadView";
import { OpenInEditor } from "../code/OpenInEditor";

const ReviewPanel = lazy(() =>
  import("../code/ReviewPanel").then((module) => ({ default: module.ReviewPanel })),
);

type Pane = "work" | "changes" | "pull";

const PANES: { key: Pane; label: string }[] = [
  { key: "work", label: "Work" },
  { key: "changes", label: "Changes" },
  { key: "pull", label: "Pull request" },
];

export function TaskCode({ threadId }: { threadId: string }) {
  const { row, harness, error } = useThreadRow(threadId);
  const { projects } = useProjects();
  const [pane, setPane] = useState<Pane>("work");
  const [insert, setInsert] = useState<{ text: string; nonce: number } | null>(null);
  const [editorOpen, setEditorOpen] = useState(0);
  const project = row?.projectId ? projects?.find((p) => p.id === row.projectId) : undefined;
  const panes = PANES.filter((item) => item.key === "work" || project);
  const shown = panes.some((item) => item.key === pane) ? pane : "work";

  if (!row || !harness) {
    return (
      <p className="text-muted-foreground p-6 text-center text-sm">
        {error ??
          (row
            ? "This thread's coding agent is not connected to this server."
            : "Loading the code…")}
      </p>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b px-3 py-1.5">
        <div role="tablist" aria-label="Code views" className="flex flex-1 items-center gap-1">
          {panes.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={shown === item.key}
              onClick={() => setPane(item.key)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium",
                shown === item.key
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="text-muted-foreground text-xs">Runs in {harness.label}</span>
        {row.cwd && (
          <button
            type="button"
            aria-label="Open in editor"
            title="Open in editor"
            onClick={() => setEditorOpen(Date.now())}
            className="text-muted-foreground hover:text-foreground hidden items-center md:inline-flex"
          >
            <SquareArrowOutUpRight className="size-3.5" aria-hidden />
          </button>
        )}
        {row.externalUrl && (
          <a
            href={row.externalUrl}
            target="_blank"
            rel="noreferrer"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
          >
            Open in {harness.label} <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </div>
      {row.cwd && editorOpen > 0 && (
        <OpenInEditor
          key={editorOpen}
          open
          onOpenChange={(open) => !open && setEditorOpen(0)}
          harness={harness}
          path={row.cwd}
        />
      )}
      <div className="min-h-0 flex-1">
        <Suspense fallback={<LoadingSpinner />}>
          {shown === "changes" && project ? (
            <ReviewPanel threadId={threadId} baseBranch={project.baseBranch} editable />
          ) : shown === "pull" ? (
            <PullPanel
              threadId={threadId}
              onAttach={(text) => {
                setInsert({ text, nonce: Date.now() });
                setPane("work");
              }}
            />
          ) : (
            <ThreadView
              id={threadId}
              harness={harness}
              header={false}
              insert={insert}
              branch={row.branch}
              pr={row.pr ?? null}
              onShowChanges={project ? () => setPane("changes") : undefined}
            />
          )}
        </Suspense>
      </div>
    </div>
  );
}
