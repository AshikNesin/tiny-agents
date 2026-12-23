import { defineWebPlugin } from "@tiny-agents/plugin/web";
import { ToolCards } from "../../client/lib/web-slots";
import { PluginApprovalCard } from "./web/PluginApprovalCard";

export const pluginBuilderWeb = defineWebPlugin({
  id: "plugin-builder",
  give: [
    ToolCards.give({ tool: "write_plugin", card: PluginApprovalCard }),
    ToolCards.give({ tool: "undo_plugin", card: PluginApprovalCard }),
  ],
});
