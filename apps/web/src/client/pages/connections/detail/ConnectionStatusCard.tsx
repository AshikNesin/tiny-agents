import { Button } from "@groot/ui/button";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { Connection } from "../../../../shared/api/connections";
import {
  authDescription,
  connectionProblem,
} from "../../../components/connections/connection-status";

export function ConnectionStatusCard({
  connection,
  busy,
  onSignIn,
  onUseSignIn,
  onReconnect,
  onEdit,
}: {
  connection: Connection;
  busy: boolean;
  onSignIn: () => void;
  onUseSignIn: () => void;
  onReconnect: () => void;
  onEdit: () => void;
}) {
  const problem = connectionProblem(connection);
  const signIn = connection.authType === "oauth" ? onSignIn : onUseSignIn;
  return (
    <div className="space-y-2">
      <p className="font-mono text-xs break-all text-muted-foreground">{connection.url}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          {authDescription(connection)} · added {formatRelativeTime(connection.createdAt)}
        </span>
        {problem?.fix !== "edit" && (
          <Button size="sm" variant="ghost" onClick={onEdit} disabled={busy}>
            Edit
          </Button>
        )}
        {(!problem || problem.fix === "edit") && (
          <Button size="sm" variant="outline" onClick={onReconnect} disabled={busy}>
            {busy ? "Reconnecting…" : "Reconnect"}
          </Button>
        )}
      </div>
      {problem && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border p-3"
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">{problem.title}</p>
            {connection.error && (
              <p className="truncate text-xs text-muted-foreground" title={connection.error}>
                {connection.error}
              </p>
            )}
          </div>
          {problem.fix === "sign-in" && (
            <Button size="sm" onClick={signIn} disabled={busy}>
              {connection.authType === "oauth" ? "Sign in" : "Use sign-in"}
            </Button>
          )}
          {problem.fix === "edit" && (
            <Button size="sm" onClick={onEdit} disabled={busy}>
              Edit
            </Button>
          )}
          {problem.fix === "reconnect" && (
            <Button size="sm" onClick={onReconnect} disabled={busy}>
              {busy ? "Reconnecting…" : "Reconnect"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
