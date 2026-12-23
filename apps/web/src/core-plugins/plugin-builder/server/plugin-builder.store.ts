import type { OwnedPlugin, PluginBuilderStore } from "@tiny-agents/agent";
import type { OwnerPlugin } from "../../../shared/api/owner-plugins";
import {
  ownerPluginHost,
  viewOwnerPlugins,
} from "../../../server/api/owner-plugins/owner-plugins.service";
import { writeOwnerPlugin } from "../../../server/api/owner-plugins/owner-plugins.write";

const STATES: Readonly<Record<OwnerPlugin["status"], string>> = {
  running: "running as written",
  changed: "changed; the approved version runs until the owner approves this one",
  waiting: "waiting for the owner's approval; not running",
  failed: "approved, but it failed to load",
};

const owned = (plugin: OwnerPlugin): OwnedPlugin => ({
  id: plugin.id,
  state: STATES[plugin.status],
  error: plugin.error,
  files: plugin.files,
});

export const pluginBuilderStore: PluginBuilderStore = {
  list: async () => (await viewOwnerPlugins(ownerPluginHost())).plugins.map(owned),
  write: (id, change) => writeOwnerPlugin(ownerPluginHost(), id, change),
};
