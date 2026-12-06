import { logger } from "@groot/core/logger";
import type { AgentHooks, AgentRuntime, Capability } from "@tiny-agents/agent";
import {
  checkPlugins,
  hooksOf,
  type ListenerEvent,
  type Listeners,
  type Plugin,
} from "@tiny-agents/plugin";
import { app } from "./app-root";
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

type ListenerArgument<E extends ListenerEvent> = Parameters<NonNullable<Listeners[E]>>[0];

function emitPluginEvent<E extends ListenerEvent>(
  event: E,
  payload: ListenerArgument<E>,
  listeners: readonly PluginListeners[] = app().pluginListeners ?? [],
): void {
  for (const { id, on } of listeners) {
    const listener = on[event] as ((payload: ListenerArgument<E>) => unknown) | undefined;
    if (!listener) continue;
    void Promise.resolve()
      .then(() => listener(payload))
      .catch((error: unknown) =>
        logger.warn({ error, plugin: id, event }, "A plugin's listener failed"),
      );
  }
}

const LISTENER_HOOKS: AgentHooks = {
  id: "plugin-listeners",
  received: (message) => emitPluginEvent("message.received", message),
  after: (call, result) =>
    emitPluginEvent("tool.finished", {
      conversationId: call.conversationId,
      name: call.name,
      isError: result.isError,
    }),
};

export function pluginHooks(list: readonly AppPlugin[] = plugins()): AgentHooks[] {
  return [...hooksOf(list), LISTENER_HOOKS];
}

function watchRuntime(runtime: AgentRuntime): () => void {
  const busy = new Set<number>();
  const offActivity = runtime.onActivity((change) => {
    const conversationId = Number(change.conversation);
    if (!change.busy) {
      busy.delete(conversationId);
      return;
    }
    if (busy.has(conversationId)) return;
    busy.add(conversationId);
    emitPluginEvent("turn.started", { conversationId });
  });
  const offWait = runtime.onWait((event) => {
    if (event.kind !== "approval") return;
    emitPluginEvent(event.change === "added" ? "approval.waiting" : "approval.answered", {
      conversationId: Number(event.conversation),
      taskId: event.task,
      ...(event.tool ? { tool: event.tool } : {}),
    });
  });
  return () => {
    offActivity();
    offWait();
  };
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
  app().pluginListeners = listeners;
  const unwatch = watchRuntime(host.runtime);
  return {
    listeners,
    async stop() {
      unwatch();
      if (app().pluginListeners === listeners) app().pluginListeners = undefined;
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
