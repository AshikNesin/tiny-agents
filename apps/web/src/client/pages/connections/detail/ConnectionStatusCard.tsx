import { Button } from "@groot/ui/button";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { Connection } from "../../../../shared/api/connections";
import { authDescription } from "../../../components/connections/connection-status";

export function ConnectionStatusCard({
  connection,
  busy,
  onSignIn,
  onReconnect,
}: {
  connection: Connection;
  busy: boolean;
  onSignIn: () => void;
  onReconnect: () => void;
}) {
  return (
    <div className="space-y-2">
      <p className="font-mono text-xs break-all text-muted-foreground">{connection.url}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          {authDescription(connection)} · added {formatRelativeTime(connection.createdAt)}
        </span>
        {connection.status === "needs_auth" ? (
          <Button size="sm" onClick={onSignIn} disabled={busy}>
            Sign in
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={onReconnect} disabled={busy}>
            Reconnect
          </Button>
        )}
      </div>
      {connection.error && <p className="text-sm text-destructive">{connection.error}</p>}
    </div>
  );
}
