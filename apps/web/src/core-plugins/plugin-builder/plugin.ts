import { createPluginBuilderToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import type { AppPlugin } from "../../server/plugins";
import { pluginBuilderStore } from "./server/plugin-builder.store";

export const pluginBuilderPlugin: AppPlugin = definePlugin({
  id: "plugin-builder",
  defaults: { bots: ["plugin-builder"] },
  toolsets: () => [createPluginBuilderToolkit(pluginBuilderStore)],
});
