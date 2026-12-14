import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, Plug, Plus } from "lucide-react";
import { z } from "zod";
import { Badge } from "@groot/ui/badge";
import { Button } from "@groot/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import { Form, FormField } from "@groot/ui/form";
import { Input } from "@groot/ui/input";
import { settingsRowClass, settingsRowsClass } from "@groot/ui/list-row";
import { Skeleton, SkeletonList } from "@groot/ui/loading-skeleton";
import { cn } from "@groot/ui/lib/utils";
import { monoClass } from "@groot/ui/typography";
import type { ApiKey, CreatedApiKey, McpConnection } from "@groot/core/mcp/mcp.schema";
import { createApiKeySchema } from "@groot/core/mcp/mcp.schema";
import { useAction } from "@groot/shell/lib/feedback";
import { formatDisplayDate } from "@groot/shell/lib/utils";
import { mcpService } from "@groot/shell/services/mcp";
import { Section } from "./layout/Section";

const SERVER_KEY = ["mcp", "server"] as const;
const KEYS_KEY = ["mcp", "keys"] as const;
const CONNECTIONS_KEY = ["mcp", "connections"] as const;

const newKeySchema = z.object({
  name: createApiKeySchema.shape.name,
  expiresInDays: z
    .string()
    .trim()
    .refine((value) => value === "" || (/^\d+$/.test(value) && Number(value) > 0), {
      message: "Enter a number of days, or leave it empty",
    }),
});

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={label}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

const codeBoxClass = "min-w-0 flex-1 rounded-lg bg-muted px-2.5 py-1.5";

function ServerSection() {
  const server = useQuery({ queryKey: SERVER_KEY, queryFn: () => mcpService.server() });
  return (
    <Section
      title="MCP server"
      description="Add this URL to an MCP client (Claude, ChatGPT, Cursor, VS Code…). Clients that support OAuth sign you in through this app; others take an API key."
    >
      {server.isLoading ? (
        <Skeleton className="h-8 w-full rounded-lg" />
      ) : server.isError || !server.data ? (
        <p className="text-sm text-destructive">Couldn’t load the server URL.</p>
      ) : (
        <div className="flex items-center gap-2">
          <code className={cn(monoClass, codeBoxClass, "truncate")}>{server.data.url}</code>
          <CopyButton value={server.data.url} label="Copy MCP server URL" />
        </div>
      )}
    </Section>
  );
}

function ApiKeysSection() {
  const keys = useQuery({ queryKey: KEYS_KEY, queryFn: () => mcpService.listKeys() });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);

  const create = useAction(
    (values: z.infer<typeof newKeySchema>) =>
      mcpService.createKey({
        name: values.name,
        expiresInDays: values.expiresInDays === "" ? null : Number(values.expiresInDays),
      }),
    {
      errorTitle: "Create failed",
      fallback: "Unable to create the API key",
      invalidate: [KEYS_KEY],
      onSuccess: (result) => {
        setCreating(false);
        setCreated(result);
      },
    },
  );

  const remove = useAction((key: ApiKey) => mcpService.deleteKey(key.id), {
    confirm: (key) => ({
      title: "Delete API key",
      description: `Clients using “${key.name}” will be signed out of the MCP server at once.`,
      confirmLabel: "Delete",
      destructive: true,
    }),
    success: "API key deleted",
    errorTitle: "Delete failed",
    fallback: "Unable to delete the API key",
    invalidate: [KEYS_KEY],
  });

  return (
    <Section
      title="API keys"
      description="For clients without OAuth: send the key as Authorization: Bearer <key>. A key acts as you."
      actions={
        <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
          <Plus />
          New key
        </Button>
      }
    >
      {keys.isLoading ? (
        <SkeletonList rows={1} leading="none" secondaryLine trailing={false} />
      ) : keys.isError ? (
        <ErrorState
          title="Couldn’t load API keys."
          action={
            <Button variant="outline" size="sm" onClick={() => keys.refetch()}>
              Retry
            </Button>
          }
        />
      ) : (keys.data ?? []).length === 0 ? (
        <EmptyState
          size="row"
          icon={KeyRound}
          title="No API keys"
          description="Create one for a client."
        />
      ) : (
        <ul className={settingsRowsClass}>
          {keys.data!.map((key) => {
            const expired = key.expiresAt !== null && new Date(key.expiresAt) <= new Date();
            return (
              <li
                key={key.id}
                className={cn(settingsRowClass, "flex items-center justify-between gap-3")}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 truncate text-sm font-medium">
                    {key.name}
                    {expired && <Badge variant="destructive">Expired</Badge>}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <code className={monoClass}>{key.prefix}…</code>
                    <span>Created {formatDisplayDate(key.createdAt)}</span>
                    <span>
                      {key.lastUsedAt
                        ? `Last used ${formatDisplayDate(key.lastUsedAt)}`
                        : "Never used"}
                    </span>
                    {key.expiresAt && !expired && (
                      <span>Expires {formatDisplayDate(key.expiresAt)}</span>
                    )}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void remove.run(key)}
                  disabled={remove.isPending}
                  className="text-destructive hover:text-destructive"
                >
                  Delete
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New API key</DialogTitle>
            <DialogDescription>
              Name it after the client or machine that will use it.
            </DialogDescription>
          </DialogHeader>
          <Form
            schema={newKeySchema}
            defaultValues={{ name: "", expiresInDays: "" }}
            onSubmit={(values) => void create.run(values)}
            className="space-y-5"
          >
            <FormField name="name" label="Name">
              <Input placeholder="e.g. Cursor on my laptop" />
            </FormField>
            <FormField name="expiresInDays" label="Expires after (days, optional)">
              <Input inputMode="numeric" placeholder="Never" />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending ? "Creating…" : "Create key"}
              </Button>
            </DialogFooter>
          </Form>
        </DialogContent>
      </Dialog>

      <Dialog open={created !== null} onOpenChange={(open) => !open && setCreated(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copy your API key</DialogTitle>
            <DialogDescription>
              This is the only time it is shown. Store it in your MCP client now.
            </DialogDescription>
          </DialogHeader>
          {created && (
            <div className="flex items-center gap-2">
              <code className={cn(monoClass, codeBoxClass, "break-all")}>{created.secret}</code>
              <CopyButton value={created.secret} label="Copy API key" />
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => setCreated(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

function ConnectionsSection() {
  const connections = useQuery({
    queryKey: CONNECTIONS_KEY,
    queryFn: () => mcpService.listConnections(),
  });

  const disconnect = useAction(
    (connection: McpConnection) => mcpService.deleteConnection(connection.id),
    {
      confirm: (connection) => ({
        title: "Disconnect app",
        description: `“${connection.clientName}” will lose access at once. It can ask to connect again.`,
        confirmLabel: "Disconnect",
        destructive: true,
      }),
      success: "App disconnected",
      errorTitle: "Disconnect failed",
      fallback: "Unable to disconnect the app",
      invalidate: [CONNECTIONS_KEY],
    },
  );

  return (
    <Section title="Connected apps" description="MCP clients you approved through OAuth.">
      {connections.isLoading ? (
        <SkeletonList rows={1} leading="none" secondaryLine trailing={false} />
      ) : connections.isError ? (
        <ErrorState
          title="Couldn’t load connected apps."
          action={
            <Button variant="outline" size="sm" onClick={() => connections.refetch()}>
              Retry
            </Button>
          }
        />
      ) : (connections.data ?? []).length === 0 ? (
        <EmptyState
          size="row"
          icon={Plug}
          title="No connected apps"
          description="Apps you approve when connecting an MCP client appear here."
        />
      ) : (
        <ul className={settingsRowsClass}>
          {connections.data!.map((connection) => (
            <li
              key={connection.id}
              className={cn(settingsRowClass, "flex items-center justify-between gap-3")}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{connection.clientName}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>Connected {formatDisplayDate(connection.createdAt)}</span>
                  <span>
                    {connection.lastUsedAt
                      ? `Last used ${formatDisplayDate(connection.lastUsedAt)}`
                      : "Never used"}
                  </span>
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void disconnect.run(connection)}
                disabled={disconnect.isPending}
                className="text-destructive hover:text-destructive"
              >
                Disconnect
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function McpSettings() {
  return (
    <>
      <ServerSection />
      <ApiKeysSection />
      <ConnectionsSection />
      <p className="text-xs text-muted-foreground">
        Everything an MCP client does, it does as you. Delete a key or disconnect an app as soon as
        you stop using it.
      </p>
    </>
  );
}
