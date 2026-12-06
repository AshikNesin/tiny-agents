import type { Capability, ChatState, ToolHooks } from "@tiny-agents/agent";

export const PLUGIN_CONTRACT = 1;

export interface TurnEnded {
  readonly conversationId: number;
  readonly startedAt?: number;
  chat(): Promise<ChatState>;
}

export interface Listeners {
  "turn.ended"?(turn: TurnEnded): unknown;
}

export interface Started {
  on?: Listeners;
  stop?(): void | Promise<void>;
}

export interface PluginParts<Host, Surface> {
  id: string;
  toolsets?(): readonly Capability[];
  tools?: Omit<ToolHooks, "id">;
  surface?: Surface;
  start?(host: Host): Started | void;
}

export interface Plugin<Host, Surface> extends PluginParts<Host, Surface> {
  contract: number;
}

export function definePlugin<Host, Surface>(
  parts: PluginParts<Host, Surface>,
): Plugin<Host, Surface> {
  return { ...parts, contract: PLUGIN_CONTRACT };
}

const ID = /^[a-z][a-z0-9-]*$/;

export function checkPlugins<P extends Plugin<unknown, unknown>>(
  plugins: readonly P[],
): readonly P[] {
  const seen = new Set<string>();
  for (const plugin of plugins) {
    if (!ID.test(plugin.id)) {
      throw new Error(`Plugin id "${plugin.id}" must be lowercase letters, digits and dashes.`);
    }
    if (seen.has(plugin.id)) throw new Error(`Two plugins share the id "${plugin.id}".`);
    seen.add(plugin.id);
    if (plugin.contract !== PLUGIN_CONTRACT) {
      throw new Error(
        `The ${plugin.id} plugin was built for plugin contract ${plugin.contract}, and this core runs contract ${PLUGIN_CONTRACT}. Update the plugin or the core.`,
      );
    }
  }
  return plugins;
}

export function toolHooksOf<P extends Plugin<unknown, unknown>>(
  plugins: readonly P[],
): ToolHooks[] {
  return plugins.flatMap((plugin) => (plugin.tools ? [{ ...plugin.tools, id: plugin.id }] : []));
}
