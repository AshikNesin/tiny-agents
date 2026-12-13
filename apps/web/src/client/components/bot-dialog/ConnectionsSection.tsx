import { Switch } from "@groot/ui/switch";
import type { ConnectionSummary } from "../../../shared/api/connections";
import { toggleId, type BotDraft } from "../../lib/bot-draft";

export function ConnectionsSection({
  connections,
  draft,
  setDraft,
}: {
  connections: ConnectionSummary[];
  draft: BotDraft;
  setDraft: (next: (current: BotDraft) => BotDraft) => void;
}) {
  if (connections.length === 0) return null;
  return (
    <div className="space-y-1">
      {connections.map((connection) => (
        <div key={connection.id} className="flex items-center gap-3 py-1.5">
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
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{connection.name}</p>
            <p className="text-muted-foreground truncate text-xs">
              {connection.toolCount} tools · {connection.status.replace("_", " ")}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
