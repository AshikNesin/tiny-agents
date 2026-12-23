import { gatedCall } from "@tiny-agents/agent/wire";
import { OwnerPluginRow } from "../../../client/components/OwnerPluginsSettings";
import type { ChatToolCall } from "../../../client/lib/chat-types";
import { useOwnerPlugins } from "../../../client/queries/owner-plugins";

export function PluginApprovalCard({ call }: { call: ChatToolCall }) {
  const { name } = gatedCall(call).args;
  const plugins = useOwnerPlugins();
  if (!plugins.latest) return null;
  const plugin = plugins.latest.plugins.find((found) => found.id === name);
  return (
    <section aria-label={`Plugin ${String(name)}`} className="bg-card rounded-lg border">
      {plugin ? (
        <OwnerPluginRow plugin={plugin} />
      ) : (
        <p className="text-muted-foreground p-3 text-sm">
          The plugin {String(name)} is no longer in your plugins folder.
        </p>
      )}
    </section>
  );
}
