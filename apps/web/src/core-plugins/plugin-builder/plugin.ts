import {
  createPluginBuilderToolkit,
  createPluginToolsToolkit,
  PLUGIN_TOOLS_TOOLKIT,
} from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import {
  ownerPluginListeners,
  ownerPluginTools,
  stopOwnerPlugins,
} from "../../server/api/owner-plugins/owner-plugins.service";
import type { AppPlugin } from "../../server/plugins";
import { pluginBuilderStore } from "./server/plugin-builder.store";

export const pluginBuilderPlugin: AppPlugin = definePlugin({
  id: "plugin-builder",
  defaults: { bots: ["plugin-builder", PLUGIN_TOOLS_TOOLKIT] },
  toolsets: () => [
    createPluginBuilderToolkit(pluginBuilderStore),
    createPluginToolsToolkit(ownerPluginTools()),
  ],
  start: () => ({ on: ownerPluginListeners(), stop: stopOwnerPlugins }),
});
