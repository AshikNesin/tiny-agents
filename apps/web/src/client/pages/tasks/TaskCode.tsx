import { Suspense, lazy, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Code2, ExternalLink } from "lucide-react";
import { Button } from "@groot/ui/button";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { PaneBar, PaneTabs } from "../../components/PaneTabs";
import { Spinner } from "../../components/ui/spinner";
import { threadPath } from "../../lib/code/api";
import { useProjects } from "../../lib/code/projects";
import { useThreadRow } from "../../lib/code/use-thread";
import { PullPanel } from "../code/PullPanel";
import { ThreadView } from "../code/ThreadView";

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
  const project = row?.projectId ? projects?.find((p) => p.id === row.projectId) : undefined;
  const panes = PANES.filter((item) => item.key === "work" || project);
  const shown = panes.some((item) => item.key === pane) ? pane : "work";

  if (!row) {
    return error ? (
      <ErrorState icon={Code2} title="This code run did not load" description={error} />
    ) : (
      <div className="flex h-full items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (!harness) {
    return (
      <EmptyState
        icon={Code2}
        title="Its coding agent is not connected"
        description="This run's coding agent is not connected to this server."
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PaneBar>
        <PaneTabs
          label="Code views"
          value={shown}
          onChange={setPane}
          tabs={panes.map((item) => ({ key: item.key, label: item.label }))}
        />
        <span className="text-muted-foreground text-xs max-sm:hidden">Runs in {harness.label}</span>
        {row.externalUrl && (
          <Button
            variant="ghost"
            size="sm"
            render={
              <a
                href={row.externalUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open in ${harness.label}`}
              />
            }
          >
            Open in {harness.label}
            <ExternalLink />
          </Button>
        )}
        <Button variant="ghost" size="sm" render={<Link to={threadPath(threadId)} />}>
          Files and terminal
          <ArrowUpRight />
        </Button>
      </PaneBar>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<Spinner />}>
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
