import { Link } from "react-router-dom";
import { Switch } from "@groot/ui/switch";
import type { ConnectionSummary } from "../../../shared/api/connections";
import { toggleId, type BotDraft } from "../../lib/bot-draft";
import { ReachRow } from "./ReachRow";

export function ConnectionsSection({
  connections,
  draft,
  setDraft,
  onLeave,
}: {
  connections: ConnectionSummary[];
  draft: BotDraft;
  setDraft: (next: (current: BotDraft) => BotDraft) => void;
  onLeave: () => void;
}) {
  if (connections.length === 0) {
    return (
      <p className="py-2 text-sm text-muted-foreground">
        No connections yet.{" "}
        <Link
          to="/connections"
          onClick={onLeave}
          className="text-foreground underline underline-offset-4"
        >
          Connect an app
        </Link>
      </p>
    );
  }
  return (
    <div className="divide-y divide-border">
      <p className="pt-3 pb-1 text-xs text-muted-foreground/70">Connections</p>
      {connections.map((connection) => (
        <ReachRow
          key={connection.id}
          title={connection.name}
          detail={`${connection.toolCount} tools · ${connection.status.replace("_", " ")}`}
        >
          <Switch
            checked={draft.connectionIds.includes(connection.id)}
            onCheckedChange={(checked) =>
              setDraft((current) => ({
                ...current,
                connectionIds: toggleId(current.connectionIds, connection.id, checked),
              }))
            }
            aria-label={`Enable ${connection.name}`}
          />
        </ReachRow>
      ))}
    </div>
  );
}
