import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@groot/ui/badge";
import { Button } from "@groot/ui/button";
import { Card } from "@groot/ui/card";
import { EmptyState } from "@groot/ui/empty-state";
import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { mcpService } from "@groot/shell/services/mcp";
import { formatDisplayDate } from "@groot/shell/lib/utils";
import type { Assistant, AssistantApproval } from "../contract";
import { assistantsApi } from "./assistants-api";
import { errorMessage } from "../../../client/lib/errors";
import { useBotChoices } from "../../../client/queries/bot-choices";
import { RESOURCE_QUERY, useResource } from "../../../client/queries/resource";
import { SETTINGS_ROW, SettingsGroup } from "../../../client/components/SettingsRows";

const ASSISTANTS_KEY = ["assistants"] as const;
const NO_BOT = "none";
const REFRESH_MS = 4_000;

function useClientNames(): (clientId: string) => string {
  const keys = useQuery({
    queryKey: ["mcp", "keys"],
    queryFn: () => mcpService.listKeys(),
    ...RESOURCE_QUERY,
  });
  const apps = useQuery({
    queryKey: ["mcp", "connections"],
    queryFn: () => mcpService.listConnections(),
    ...RESOURCE_QUERY,
  });
  return (clientId) => {
    const keyId = /^api_key:(\d+)$/.exec(clientId)?.[1];
    if (keyId !== undefined) {
      const key = keys.data?.find((candidate) => String(candidate.id) === keyId);
      return key ? `${key.name} (API key)` : "A deleted API key";
    }
    return apps.data?.find((app) => app.clientId === clientId)?.clientName ?? clientId;
  };
}

function ApprovalRow({
  name,
  approval,
  decide,
}: {
  name: string;
  approval: AssistantApproval;
  decide: (decision: "approved" | "denied") => void;
}) {
  return (
    <Card className="flex-row flex-wrap items-center justify-between gap-3 px-4">
      <div className="min-w-0 text-sm">
        <p className="font-medium">
          {name} wants to use <code>{approval.tool}</code>
        </p>
        {(approval.subject ?? approval.preview) && (
          <p className="text-muted-foreground truncate text-xs">
            {approval.subject ?? approval.preview}
          </p>
        )}
      </div>
      <div className="flex gap-1.5">
        <Button size="sm" variant="outline" onClick={() => decide("denied")}>
          Deny
        </Button>
        <Button size="sm" onClick={() => decide("approved")}>
          Approve
        </Button>
      </div>
    </Card>
  );
}

function AssistantRow({
  assistant,
  name,
  bots,
  save,
}: {
  assistant: Assistant;
  name: string;
  bots: { id: string; name: string }[];
  save: (work: Promise<Assistant>, fallback: string) => void;
}) {
  const last = assistant.calls[0];
  return (
    <li className={cn(SETTINGS_ROW, "space-y-3")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 truncate text-sm font-medium">
            {name}
            {assistant.approvals.length > 0 && <Badge variant="warning">Needs approval</Badge>}
          </p>
          <p className="text-muted-foreground text-xs">
            {last
              ? `Last used ${last.tool}${last.failed ? " (failed)" : ""} on ${formatDisplayDate(last.createdAt)}`
              : assistant.bot
                ? "No tool calls yet"
                : "No bot: it can only see who you are"}
          </p>
        </div>
        <Select
          value={assistant.bot?.id ?? NO_BOT}
          onValueChange={(next) =>
            save(
              assistantsApi.bind({
                params: { id: assistant.id },
                body: { botId: next === NO_BOT ? null : (next as string) },
              }),
              "Couldn't change the bot",
            )
          }
        >
          <SelectTrigger aria-label={`Bot for ${name}`} className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_BOT}>No bot</SelectItem>
            {bots.map((bot) => (
              <SelectItem key={bot.id} value={bot.id}>
                {bot.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {assistant.approvals.map((approval) => (
        <ApprovalRow
          key={approval.taskId}
          name={name}
          approval={approval}
          decide={(decision) =>
            save(
              assistantsApi.decide({
                params: { id: assistant.id, taskId: approval.taskId },
                body: { decision },
              }),
              "Couldn't answer the approval",
            )
          }
        />
      ))}
    </li>
  );
}

export function AssistantsSettings() {
  const client = useQueryClient();
  const assistants = useResource(
    ASSISTANTS_KEY,
    () => assistantsApi.list(),
    "Failed to load assistants",
    { refetchInterval: REFRESH_MS },
  );
  const bots = useBotChoices();
  const nameOf = useClientNames();
  const save = (work: Promise<Assistant>, fallback: string) => {
    work
      .then((saved) =>
        client.setQueryData<Assistant[]>(ASSISTANTS_KEY, (current) =>
          current?.map((one) => (one.id === saved.id ? saved : one)),
        ),
      )
      .catch((error: unknown) => toast.error(errorMessage(error, fallback)));
  };
  return (
    <SettingsGroup
      title="Assistants"
      description="Give a connected assistant one bot. It can then do what that bot can: what the bot's autonomy lets it do runs at once, and the rest waits for you here. It never sees a vault secret."
    >
      {assistants.status === "failed" ? (
        <p className={cn(SETTINGS_ROW, "text-muted-foreground text-sm")}>{assistants.loadError}</p>
      ) : assistants.status === "loading" ? (
        <SkeletonList
          label="Loading assistants"
          rows={1}
          leading="none"
          secondaryLine
          trailing={false}
        />
      ) : assistants.data.length === 0 ? (
        <EmptyState
          size="row"
          icon={Bot}
          title="No assistants yet"
          description="An MCP client appears here after its first request."
        />
      ) : (
        <ul className="divide-border divide-y">
          {assistants.data.map((assistant) => (
            <AssistantRow
              key={assistant.id}
              assistant={assistant}
              name={nameOf(assistant.clientId)}
              bots={(bots.data ?? []).map((bot) => ({ id: bot.id, name: bot.name }))}
              save={save}
            />
          ))}
        </ul>
      )}
    </SettingsGroup>
  );
}
