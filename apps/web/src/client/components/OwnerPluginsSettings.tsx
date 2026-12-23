import { toast } from "sonner";
import { Badge } from "@groot/ui/badge";
import { Button } from "@groot/ui/button";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import type { OwnerPlugin, OwnerPluginStatus } from "../../shared/api/owner-plugins";
import { errorMessage } from "../lib/errors";
import { useOwnerPluginActions, useOwnerPlugins } from "../queries/owner-plugins";
import { SETTINGS_ROW, SettingsGroup } from "./SettingsRows";

const STATUS_LABELS: Readonly<Record<OwnerPluginStatus, string>> = {
  running: "Running",
  changed: "Changed, waiting for you",
  waiting: "Waiting for you",
  failed: "Failed to load",
};

function halves(plugin: OwnerPlugin): string {
  if (plugin.server && plugin.page) return "Server and page";
  if (plugin.server) return "Server only";
  return plugin.page ? "Page only" : "No plugin.ts or web.tsx";
}

function PluginRow({ plugin }: { plugin: OwnerPlugin }) {
  const { approve, switchOff } = useOwnerPluginActions();
  const busy = approve.isPending || switchOff.isPending;
  const needsApproval = plugin.runningHash !== plugin.hash;
  const run = () =>
    approve.mutate(
      { id: plugin.id, hash: plugin.hash },
      {
        onSuccess: () =>
          toast.success(
            plugin.page ? "Approved. Reload the page to see its pages." : "Approved and running.",
          ),
        onError: (error) => toast.error(errorMessage(error, "Could not approve the plugin")),
      },
    );
  const stop = () =>
    switchOff.mutate(plugin.id, {
      onError: (error) => toast.error(errorMessage(error, "Could not switch the plugin off")),
    });
  return (
    <div className={SETTINGS_ROW}>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{plugin.id}</span>
            <Badge variant={plugin.status === "failed" ? "destructive" : "secondary"}>
              {STATUS_LABELS[plugin.status]}
            </Badge>
            <span className="text-muted-foreground text-xs">{halves(plugin)}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {needsApproval && (
              <Button size="sm" disabled={busy} onClick={run}>
                {plugin.runningHash ? "Approve the change" : "Approve and run"}
              </Button>
            )}
            {plugin.runningHash && (
              <Button size="sm" variant="outline" disabled={busy} onClick={stop}>
                Switch off
              </Button>
            )}
          </div>
        </div>
        {plugin.error && <p className="text-destructive text-sm">{plugin.error}</p>}
        <details>
          <summary className="text-muted-foreground cursor-pointer text-sm">
            Read its {plugin.files.length === 1 ? "file" : `${plugin.files.length} files`}
          </summary>
          {plugin.files.map((file) => (
            <figure key={file.path} className="mt-3">
              <figcaption className="text-muted-foreground text-xs">{file.path}</figcaption>
              <pre className="bg-muted mt-1 max-h-96 overflow-auto rounded-md p-3 text-xs">
                {file.text}
              </pre>
            </figure>
          ))}
        </details>
      </div>
    </div>
  );
}

export function OwnerPluginsSettings() {
  const plugins = useOwnerPlugins();
  if (plugins.status === "loading") {
    return <SkeletonList label="Loading your plugins" rows={2} leading="none" />;
  }
  if (!plugins.latest) {
    return <p className="text-muted-foreground text-sm">{plugins.loadError}</p>;
  }
  const { folder, plugins: list } = plugins.latest;
  return (
    <SettingsGroup
      title="Your plugins"
      description={
        <>
          Each folder in <code>{folder}</code> is a plugin. It runs inside this server, so nothing
          in it runs until you have read it and approved it, and a change waits for you again.
        </>
      }
    >
      {list.length === 0 ? (
        <div className={SETTINGS_ROW}>
          <p className="text-muted-foreground text-sm">
            No plugins yet. Add a folder with a <code>plugin.ts</code> or a <code>web.tsx</code>.
          </p>
        </div>
      ) : (
        list.map((plugin) => <PluginRow key={plugin.id} plugin={plugin} />)
      )}
    </SettingsGroup>
  );
}
