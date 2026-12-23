import type { OwnedPlugin, PluginBuilderStore } from "@tiny-agents/agent";
import type { OwnerPlugin } from "../../../shared/api/owner-plugins";
import {
  runIfItLoads,
  ownerPluginHost,
  viewOwnerPlugins,
} from "../../../server/api/owner-plugins/owner-plugins.service";
import { writeOwnerPlugin } from "../../../server/api/owner-plugins/owner-plugins.write";

const STATES: Readonly<Record<OwnerPlugin["status"], string>> = {
  running: "running as written",
  changed:
    "changed on disk; the version before it runs until it is written again or the owner approves it",
  waiting: "not running; the owner switched it off or has not approved it",
  failed: "failed to load",
};

const owned = (plugin: OwnerPlugin): OwnedPlugin => ({
  id: plugin.id,
  state: STATES[plugin.status],
  error: plugin.error,
  files: plugin.files,
});

export const pluginBuilderStore: PluginBuilderStore = {
  list: async () => (await viewOwnerPlugins(ownerPluginHost())).plugins.map(owned),
  write: async (id, change) => {
    const host = ownerPluginHost();
    const saved = await writeOwnerPlugin(host, id, change);
    if (saved.status === "refused") return saved;
    if (saved.problems.length > 0) return { ...saved, error: null };
    return { ...saved, error: await runIfItLoads(host, id) };
  },
};
