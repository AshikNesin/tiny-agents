import { logger } from "@groot/core/logger";
import type { AgentRuntime, Capability, ToolHooks } from "@tiny-agents/agent";
import { checkPlugins, toolHooksOf, type Listeners, type Plugin } from "@tiny-agents/plugin";
import type { Feature } from "./api/features";
import type { SideCaller } from "./api/bots/side-call";
import { memoryPlugin } from "./api/memories/memories.plugin";

export interface PluginHost {
  runtime: AgentRuntime;
  sideCaller: SideCaller | undefined;
}

type PluginSurface = Omit<Feature, "name">;

export type AppPlugin = Plugin<PluginHost, PluginSurface>;

export function plugins(): readonly AppPlugin[] {
  return checkPlugins([memoryPlugin]);
}

export interface PluginListeners {
  id: string;
  on: Listeners;
}

export interface StartedPlugins {
  listeners: readonly PluginListeners[];
  stop(): Promise<void>;
}

export function pluginToolsets(list: readonly AppPlugin[] = plugins()): Capability[] {
  return list.flatMap((plugin) => [...(plugin.toolsets?.() ?? [])]);
}

export function pluginToolHooks(list: readonly AppPlugin[] = plugins()): ToolHooks[] {
  return toolHooksOf(list);
}

export function startPlugins(
  host: PluginHost,
  list: readonly AppPlugin[] = plugins(),
): StartedPlugins {
  const listeners: PluginListeners[] = [];
  const stops: { id: string; stop: () => void | Promise<void> }[] = [];
  for (const plugin of list) {
    const started = plugin.start?.(host);
    if (!started) continue;
    if (started.on) listeners.push({ id: plugin.id, on: started.on });
    if (started.stop) stops.push({ id: plugin.id, stop: started.stop });
  }
  return {
    listeners,
    async stop() {
      for (const { id, stop } of stops.reverse()) {
        try {
          await stop();
        } catch (error) {
          logger.warn({ error, plugin: id }, "A plugin failed to stop");
        }
      }
    },
  };
}
