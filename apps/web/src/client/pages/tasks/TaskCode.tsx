import { Suspense, lazy, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  Code2,
  ExternalLink,
  MoreHorizontal,
  SquareArrowOutUpRight,
  X,
} from "lucide-react";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { cn } from "@groot/ui/lib/utils";
import { PaneTabs } from "../../components/PaneTabs";
import { NavButton } from "../../components/shell/NavButton";
import { Spinner } from "../../components/ui/spinner";
import type { HarnessInfo, ThreadSummary } from "../../lib/code/api";
import { groupOf } from "../../lib/code/list";
import { useProjects } from "../../lib/code/projects";
import { useThreadRow } from "../../lib/code/use-thread";
import { useMediaQuery } from "../../lib/media-query";
import { useArchive } from "../code/controls";
import { OpenInEditor } from "../code/OpenInEditor";
import { PullPanel } from "../code/PullPanel";
import { ThreadSidePane } from "../code/ResizablePane";
import { ThreadView } from "../code/ThreadView";
import { useReviewFiles } from "../code/use-review-files";

const ReviewPanel = lazy(() =>
  import("../code/ReviewPanel").then((module) => ({ default: module.ReviewPanel })),
);

type Panel = "changes" | "pull";

const PANELS: { key: Panel; label: string }[] = [
  { key: "changes", label: "Changes" },
  { key: "pull", label: "Pull request" },
];

const NARROW = "(max-width: 1023px)";

type Group = ReturnType<typeof groupOf>;

const STATUS: Record<Group, { label: string; dot: string; pill: string }> = {
  "needs-you": { label: "Needs you", dot: "bg-warning", pill: "bg-warning/15 text-warning" },
  working: {
    label: "Working",
    dot: "bg-info animate-pulse motion-reduce:animate-none",
    pill: "bg-muted text-muted-foreground",
  },
  review: { label: "In review", dot: "bg-success", pill: "bg-muted text-muted-foreground" },
  done: { label: "Done", dot: "bg-success", pill: "bg-muted text-muted-foreground" },
};

function StatusPill({ row }: { row: ThreadSummary }) {
  const status = STATUS[groupOf(row)];
  return (
    <span
      title={row.status?.reason ?? undefined}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full px-2 text-xs font-medium max-sm:px-1.5",
        row.archived ? "bg-muted text-muted-foreground" : status.pill,
      )}
      data-testid="code-status"
    >
      {!row.archived && <span className={cn("size-1.5 rounded-full", status.dot)} aria-hidden />}
      <span className={cn(!row.archived && "max-sm:sr-only")}>
        {row.archived ? "Archived" : status.label}
      </span>
    </span>
  );
}

function DiffButton({
  threadId,
  pressed,
  onToggle,
}: {
  threadId: string;
  pressed: boolean;
  onToggle(): void;
}) {
  const { files } = useReviewFiles(threadId, "base").workspace;
  const additions = (files ?? []).reduce((sum, file) => sum + file.additions, 0);
  const deletions = (files ?? []).reduce((sum, file) => sum + file.deletions, 0);
  return (
    <Button
      variant={pressed ? "outline" : "ghost"}
      size="sm"
      aria-pressed={pressed}
      onClick={onToggle}
      data-testid="code-diff-toggle"
    >
      Diff
      {additions + deletions > 0 && (
        <span className="font-normal tabular-nums max-sm:hidden">
          <span className="text-success">+{additions}</span>{" "}
          <span className="text-destructive">-{deletions}</span>
        </span>
      )}
    </Button>
  );
}

function ThreadMenu({ row, harness }: { row: ThreadSummary; harness: HarnessInfo }) {
  const archive = useArchive();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="More" title="More" />}
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {row.externalUrl && (
          <DropdownMenuItem
            render={(linkProps) => (
              <a {...linkProps} href={row.externalUrl} target="_blank" rel="noreferrer">
                {linkProps.children}
              </a>
            )}
          >
            <ExternalLink />
            Open in {harness.label}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={() => void archive(row, !row.archived, { leave: !row.archived })}
        >
          {row.archived ? <ArchiveRestore /> : <Archive />}
          {row.archived ? "Restore thread" : "Archive thread"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const BAR = "border-border flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4";

function Title({ children }: { children: string }) {
  return <h1 className="min-w-0 truncate text-sm font-medium">{children}</h1>;
}

export function TaskCode({ threadId, page = false }: { threadId: string; page?: boolean }) {
  const { row, harness, error } = useThreadRow(threadId);
  const { projects } = useProjects();
  const archive = useArchive();
  const narrow = useMediaQuery(NARROW);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [insert, setInsert] = useState<{ text: string; nonce: number } | null>(null);
  const [editorOpen, setEditorOpen] = useState(0);
  const project = row?.projectId ? projects?.find((p) => p.id === row.projectId) : undefined;
  const shown = project ? panel : null;
  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next));

  if (!row || !harness) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        {page && (
          <header className={BAR}>
            <NavButton />
            <Title>{row?.title || "Code"}</Title>
          </header>
        )}
        <div className="flex min-h-0 flex-1 items-center justify-center">
          {row ? (
            <EmptyState
              icon={Code2}
              title="Its coding agent is not connected"
              description="This run's coding agent is not connected to this server."
            />
          ) : error ? (
            <ErrorState
              icon={Code2}
              title="Can't open this code run"
              description={error}
              action={
                page && (
                  <Button variant="outline" size="sm" render={<Link to="/tasks" />}>
                    Back to Home
                  </Button>
                )
              }
            />
          ) : (
            <Spinner />
          )}
        </div>
      </div>
    );
  }

  const context = [project?.name, row.branch].filter(Boolean).join(" · ");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className={BAR}>
        {page && <NavButton />}
        {page && <Title>{row.title || "Untitled"}</Title>}
        {page && <StatusPill row={row} />}
        <span
          className={cn(
            "text-muted-foreground min-w-0 truncate text-xs",
            context && "font-mono",
            page && "max-sm:hidden",
          )}
        >
          {context || `Runs in ${harness.label}`}
        </span>
        <span className="flex-1" />
        {project && (
          <>
            <Button
              variant={shown === "pull" ? "outline" : "ghost"}
              size="sm"
              aria-pressed={shown === "pull"}
              aria-label="Pull request"
              onClick={() => toggle("pull")}
              className="tabular-nums"
            >
              {row.pr ? `PR #${row.pr.number}` : "PR"}
            </Button>
            <DiffButton
              threadId={threadId}
              pressed={shown === "changes"}
              onToggle={() => toggle("changes")}
            />
          </>
        )}
        {row.cwd && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-md:hidden"
            aria-label="Open in editor"
            title="Open in editor"
            onClick={() => setEditorOpen(Date.now())}
          >
            <SquareArrowOutUpRight />
          </Button>
        )}
        <ThreadMenu row={row} harness={harness} />
      </header>
      {row.cwd && editorOpen > 0 && (
        <OpenInEditor
          key={editorOpen}
          open
          onOpenChange={(open) => !open && setEditorOpen(0)}
          harness={harness}
          path={row.cwd}
        />
      )}
      <div className="flex min-h-0 flex-1">
        <div hidden={(narrow && shown !== null) || undefined} className="h-full min-w-0 flex-1">
          <ThreadView
            id={threadId}
            harness={harness}
            insert={insert}
            onShowChanges={project ? () => setPanel("changes") : undefined}
          />
        </div>
        {shown && project && (
          <ThreadSidePane>
            <div className="border-border flex h-12 shrink-0 items-center gap-1 border-b px-2">
              <PaneTabs label="Code views" value={shown} onChange={setPanel} tabs={PANELS} />
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close the panel"
                title="Close the panel"
                onClick={() => setPanel(null)}
              >
                <X />
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              <Suspense
                fallback={
                  <div className="flex justify-center p-6">
                    <Spinner />
                  </div>
                }
              >
                {shown === "changes" ? (
                  <ReviewPanel threadId={threadId} baseBranch={project.baseBranch} editable />
                ) : (
                  <PullPanel
                    threadId={threadId}
                    onAttach={(text) => {
                      setInsert({ text, nonce: Date.now() });
                      if (narrow) setPanel(null);
                    }}
                    onArchive={() => void archive(row, true, { leave: true })}
                  />
                )}
              </Suspense>
            </div>
          </ThreadSidePane>
        )}
      </div>
    </div>
  );
}
