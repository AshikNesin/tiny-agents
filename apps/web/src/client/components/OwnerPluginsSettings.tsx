import { toast } from "sonner";
import { Badge } from "@groot/ui/badge";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { useConfirm } from "@groot/ui/primitives";
import type {
  OwnerPlugin,
  OwnerPluginFile,
  OwnerPluginStatus,
} from "../../shared/api/owner-plugins";
import { errorMessage } from "../lib/errors";
import { ownerPluginChanges, type DiffLine, type FileChange } from "../lib/owner-plugin-diff";
import { useOwnerPluginActions, useOwnerPlugins } from "../queries/owner-plugins";
import { SETTINGS_ROW, SettingsGroup } from "./SettingsRows";

const STATUS_LABELS: Readonly<Record<OwnerPluginStatus, string>> = {
  running: "Running",
  changed: "Changed, waiting for you",
  waiting: "Waiting for you",
  failed: "Failed to load",
};

function halves(plugin: OwnerPlugin): string {
  if (plugin.builtIn) return "Your changes to a built-in plugin";
  if (plugin.server && plugin.page) return "Server and page";
  if (plugin.server) return "Server only";
  return plugin.page ? "Page only" : "No plugin.ts or web.tsx";
}

const CHANGE_LABELS: Readonly<Record<FileChange["kind"], string>> = {
  added: "new file",
  removed: "removed",
  changed: "changed",
};

const LINE_STYLES: Readonly<Record<DiffLine["kind"], string>> = {
  added: "bg-success/15",
  removed: "bg-destructive/15",
  same: "text-muted-foreground",
};

const LINE_MARKS: Readonly<Record<DiffLine["kind"], string>> = {
  added: "+",
  removed: "-",
  same: " ",
};

const LINE_TAGS = { added: "ins", removed: "del", same: "div" } as const;

function PluginChanges({
  approved,
  files,
}: Pick<OwnerPlugin, "files"> & { approved: OwnerPluginFile[] }) {
  const changes = ownerPluginChanges(approved, files);
  return (
    <section aria-label="Changes since you approved it" className="space-y-3">
      <p className="text-sm">
        Changes since you approved it. The approved version keeps running until you approve these.
      </p>
      {changes.map((change) => (
        <figure key={change.path}>
          <figcaption className="text-muted-foreground text-xs">
            {change.path} · {CHANGE_LABELS[change.kind]}
          </figcaption>
          <pre className="bg-muted mt-1 max-h-96 overflow-auto rounded-md py-3 text-xs">
            {change.lines.map((line, index) => {
              const Line = LINE_TAGS[line.kind];
              return (
                <Line key={index} className={cn("block px-3 no-underline", LINE_STYLES[line.kind])}>
                  {LINE_MARKS[line.kind]} {line.text}
                </Line>
              );
            })}
          </pre>
        </figure>
      ))}
    </section>
  );
}

export function OwnerPluginRow({ plugin }: { plugin: OwnerPlugin }) {
  const { approve, switchOff, undo, remove } = useOwnerPluginActions();
  const confirm = useConfirm();
  const busy = approve.isPending || switchOff.isPending || undo.isPending || remove.isPending;
  const needsApproval = plugin.runningHash !== plugin.hash;
  const run = () =>
    approve.mutate(
      { id: plugin.id, hash: plugin.hash },
      {
        onSuccess: () => toast.success("Approved and running."),
        onError: (error) => toast.error(errorMessage(error, "Could not approve the plugin")),
      },
    );
  const stop = () =>
    switchOff.mutate(plugin.id, {
      onError: (error) => toast.error(errorMessage(error, "Could not switch the plugin off")),
    });
  const goBack = () =>
    undo.mutate(plugin.id, {
      onSuccess: () => toast.success("Went back one version."),
      onError: (error) => toast.error(errorMessage(error, "Could not undo the change")),
    });
  const deletePlugin = async () => {
    const sure = await confirm({
      title: `Delete ${plugin.id}?`,
      description:
        "It is stopped, and its folder and everything it saved are removed. This can't be undone.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!sure) return;
    remove.mutate(plugin.id, {
      onSuccess: () => toast.success("Plugin deleted"),
      onError: (error) => toast.error(errorMessage(error, "Could not delete the plugin")),
    });
  };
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
            {plugin.undoable && (
              <Button size="sm" variant="outline" disabled={busy} onClick={goBack}>
                Undo last change
              </Button>
            )}
            {!plugin.builtIn && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void deletePlugin()}
                aria-label={`Delete ${plugin.id}`}
              >
                Delete
              </Button>
            )}
          </div>
        </div>
        {plugin.error && <p className="text-destructive text-sm">{plugin.error}</p>}
        {plugin.tools.length > 0 && (
          <p className="text-muted-foreground text-sm">
            Gives your bots: <code>{plugin.tools.join(", ")}</code>
          </p>
        )}
        {plugin.approved && <PluginChanges approved={plugin.approved} files={plugin.files} />}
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
        list.map((plugin) => <OwnerPluginRow key={plugin.id} plugin={plugin} />)
      )}
    </SettingsGroup>
  );
}
