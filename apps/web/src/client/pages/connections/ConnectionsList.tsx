import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Plug, Plus } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { Section } from "@groot/shell/components/layout/Section";
import type { Connection } from "../../../shared/api/connections";
import { connectionAuth } from "../../lib/connection-auth";
import { errorMessage } from "../../lib/errors";
import { useConnections } from "../../queries/connections";
import { onConnectionChange } from "../../store/bots";
import { rowClass, rowsClass } from "../../components/library";
import { AddConnectionDialog } from "../../components/connections/AddConnectionDialog";
import { useOpenNewFromUrl } from "../../lib/open-from-url";
import {
  ConnectionStatusBadge,
  connectionProblem,
  needsAttention,
} from "../../components/connections/connection-status";

function signIn(connection: Connection) {
  void connectionAuth.signIn(connection.id).then((outcome) => {
    if (outcome.status === "no_url") toast.error("No sign-in URL returned");
    else if (outcome.status === "blocked") toast.error("Allow pop-ups to finish signing in");
    else if (outcome.status === "failed")
      toast.error(errorMessage(outcome.error, "Failed to start sign-in"));
  });
}

function ConnectionRows({ connections }: { connections: Connection[] }) {
  return (
    <ul role="list" className={rowsClass}>
      {connections.map((connection) => {
        const problem = connectionProblem(connection);
        return (
          <li key={connection.id} className="flex items-center gap-2">
            <Link to={`/connections/${connection.id}`} className={cn(rowClass, "min-w-0 flex-1")}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-foreground">{connection.name}</p>
                {problem ? (
                  <p className="truncate text-xs text-muted-foreground">{problem.title}</p>
                ) : (
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {connection.url}
                  </p>
                )}
              </div>
              <span className="hidden shrink-0 text-xs text-muted-foreground/70 sm:inline">
                {connection.tools.length === 1 ? "1 tool" : `${connection.tools.length} tools`}
              </span>
              <ConnectionStatusBadge status={connection.status} />
            </Link>
            {connection.status === "needs_auth" && (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Sign in to ${connection.name}`}
                onClick={() => signIn(connection)}
              >
                Sign in
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ConnectionsList() {
  const navigate = useNavigate();
  const resource = useConnections();
  const refresh = resource.refresh;
  const connections = resource.status === "ready" ? resource.data : null;
  const [addOpen, setAddOpen] = useState(false);
  useOpenNewFromUrl(() => setAddOpen(true));

  useEffect(() => {
    const offChange = onConnectionChange(() => void refresh());
    const offSignIn = connectionAuth.onCompleted(undefined, () => void refresh());
    return () => {
      offChange();
      offSignIn();
    };
  }, [refresh]);

  const groups = useMemo(
    () => ({
      attention: (connections ?? []).filter((connection) => needsAttention(connection.status)),
      connected: (connections ?? []).filter((connection) => !needsAttention(connection.status)),
    }),
    [connections],
  );

  return (
    <PageLayout
      title="Connections"
      actions={
        <Button size="sm" onClick={() => setAddOpen(true)}>
          <Plus />
          Add connection
        </Button>
      }
    >
      {resource.status === "failed" ? (
        <ErrorState
          title="Couldn't load connections"
          description={resource.loadError}
          action={
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              Retry
            </Button>
          }
        />
      ) : resource.status === "loading" ? (
        <SkeletonList rows={4} secondaryLine />
      ) : resource.data.length === 0 ? (
        <EmptyState
          icon={Plug}
          title="No connections yet"
          description="Add any remote MCP server to give your bots its tools."
          action={
            <Button size="sm" onClick={() => setAddOpen(true)}>
              Add connection
            </Button>
          }
        />
      ) : (
        <>
          {groups.attention.length > 0 && (
            <Section title="Needs attention" meta={String(groups.attention.length)}>
              <ConnectionRows connections={groups.attention} />
            </Section>
          )}
          {groups.connected.length > 0 &&
            (groups.attention.length > 0 ? (
              <Section title="Connected" meta={String(groups.connected.length)}>
                <ConnectionRows connections={groups.connected} />
              </Section>
            ) : (
              <ConnectionRows connections={groups.connected} />
            ))}
        </>
      )}

      <AddConnectionDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={(connection) => {
          setAddOpen(false);
          void navigate(`/connections/${connection.id}`);
        }}
      />
    </PageLayout>
  );
}
