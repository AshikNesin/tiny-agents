import { Type } from "typebox";
import { errorText } from "@tiny-agents/std";
import type { Capability } from "../capabilities";
import { defineToolkit, tool } from "../toolkit";
import { fail, ok } from "./result";

export interface PluginTool {
  plugin: string;
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  run(args: Record<string, unknown>): unknown;
}

export const PLUGIN_TOOLS_TOOLKIT = "plugin-tools";

export function pluginToolName(plugin: string, name: string): string {
  return `${plugin.replaceAll("-", "_")}_${name}`;
}

const textOf = (value: unknown) =>
  typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "Done.");

export function createPluginToolsToolkit(tools: readonly PluginTool[]): Capability {
  return defineToolkit({
    id: PLUGIN_TOOLS_TOOLKIT,
    cataloged: true,
    name: "Your plugins' tools",
    description: "Tools that the owner's own plugins give to bots",
    tools: tools.map((given) => {
      const name = pluginToolName(given.plugin, given.name);
      return tool({
        name,
        ownerOnly: true,
        label: `Used ${given.plugin}: ${given.name}`,
        askLabel: `use ${given.name} from the plugin ${given.plugin}`,
        summary: given.description,
        description: given.description,
        parameters: Type.Unsafe<Record<string, unknown>>(given.parameters),
        replay: "unsafe",
        execute: async (args) => {
          try {
            return ok(textOf(await given.run(args)));
          } catch (error) {
            return fail(`${name}: ${errorText(error)}`);
          }
        },
      });
    }),
  });
}
