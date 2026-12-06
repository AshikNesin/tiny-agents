import { logger } from "@groot/core/logger";
import type { AgentHooks, AgentRuntime, Capability, HarnessPlugin } from "@tiny-agents/agent";
import type { DiscoverInput, ModelConfig, ModelProvider } from "@tiny-agents/models";
import type { HarnessHost, HarnessInstance } from "@tiny-agents/code/server";
import {
  checkPlugins,
  hooksOf,
  type Channel,
  type ListenerEvent,
  type Listeners,
  type Plugin,
} from "@tiny-agents/plugin";
import { app } from "./app-root";
import { appEnv, type AppEnv } from "./env";
import type { Feature } from "./api/features";
import type { SideCaller } from "./api/bots/side-call";
import { botChannel } from "./api/bots/bots.channel";
import { artifactsPlugin } from "./api/artifacts/artifacts.plugin";
import { codePlugin } from "./api/code/code.plugin";
import { connectionsPlugin } from "./api/connections/connections.plugin";
import { browserPlugin } from "./api/live/browser.plugin";
import { claudeCodePlugin } from "./api/claude-code/claude-code.plugin";
import { computerPlugin } from "./api/live/computer.plugin";
import { memoryPlugin } from "./api/memories/memories.plugin";
import { pullsPlugin } from "./api/pulls/pulls.plugin";
import { reviewsPlugin } from "./api/reviews/reviews.plugin";
import { routinesPlugin } from "./api/routines/routines.plugin";
import { sandboxPlugin } from "./api/sandbox/sandbox.plugin";
import { skillsPlugin } from "./api/skills/skills.plugin";
import { tasksPlugin } from "./api/tasks/tasks.plugin";
import { webPlugin } from "./api/web/web.plugin";

export interface PluginHost {
  runtime: AgentRuntime;
  sideCaller: SideCaller | undefined;
  channel: Channel;
}

export interface CodeHarnessInput {
  env: AppEnv;
  host: HarnessHost;
}

type PluginSurface = Omit<Feature, "name" | "routes"> & {
  routes?: NonNullable<Feature["routes"]> | readonly NonNullable<Feature["routes"]>[];
  codeHarness?: (input: CodeHarnessInput) => HarnessInstance | undefined;
  listClaudePlan?: () => NonNullable<DiscoverInput["listClaudePlan"]>;
  terminalLines?: () => Readonly<Record<string, string>>;
};

export interface ToolsetInput {
  env: AppEnv;
  config: ModelConfig;
}

export type AppPlugin = Plugin<PluginHost, PluginSurface, ToolsetInput>;

function optInPlugins(): readonly AppPlugin[] {
  return [claudeCodePlugin];
}

function chosenOptIns(env: AppEnv): AppPlugin[] {
  const available = optInPlugins();
  const ids = (env.PLUGINS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return ids.map((id) => {
    const plugin = available.find((candidate) => candidate.id === id);
    if (!plugin) {
      throw new Error(
        `PLUGINS names "${id}", which is not an opt-in plugin. Choose from: ${available.map((p) => p.id).join(", ")}.`,
      );
    }
    return plugin;
  });
}

export function plugins(env: AppEnv = appEnv()): readonly AppPlugin[] {
  return checkPlugins([
    skillsPlugin,
    memoryPlugin,
    tasksPlugin,
    routinesPlugin,
    artifactsPlugin,
    webPlugin,
    sandboxPlugin,
    browserPlugin,
    codePlugin,
    computerPlugin,
    pullsPlugin,
    reviewsPlugin,
    connectionsPlugin,
    ...chosenOptIns(env),
  ]);
}

export function pluginIds(list: readonly AppPlugin[] = plugins()): string[] {
  return list.map((plugin) => plugin.id);
}

export interface PluginListeners {
  id: string;
  on: Listeners;
}

export interface StartedPlugins {
  listeners: readonly PluginListeners[];
  stop(): Promise<void>;
}

export function pluginToolsets(
  input: ToolsetInput,
  list: readonly AppPlugin[] = plugins(),
): Capability[] {
  return list.flatMap((plugin) => [...(plugin.toolsets?.(input) ?? [])]);
}

export function pluginHarnesses(
  input: ToolsetInput,
  list: readonly AppPlugin[] = plugins(),
): HarnessPlugin[] {
  return list.flatMap((plugin) => [...(plugin.harnesses?.(input) ?? [])]);
}

export function pluginCodeHarnesses(
  input: CodeHarnessInput,
  list: readonly AppPlugin[] = plugins(input.env),
): HarnessInstance[] {
  return list.flatMap((plugin) => plugin.surface?.codeHarness?.(input) ?? []);
}

export function pluginClaudePlanLister(
  list: readonly AppPlugin[] = plugins(),
): NonNullable<DiscoverInput["listClaudePlan"]> | undefined {
  for (const plugin of list) {
    const lister = plugin.surface?.listClaudePlan?.();
    if (lister) return lister;
  }
  return undefined;
}

export function pluginTerminalLine(
  preset: string,
  list: readonly AppPlugin[] = plugins(),
): string | undefined {
  for (const plugin of list) {
    const line = plugin.surface?.terminalLines?.()[preset];
    if (line) return line;
  }
  return undefined;
}

export function pluginProviders(list: readonly AppPlugin[] = plugins()): ModelProvider[] {
  return list.flatMap((plugin) => [...(plugin.inference?.() ?? [])]);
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
  base: Omit<PluginHost, "channel">,
  list: readonly AppPlugin[] = plugins(),
): StartedPlugins {
  const host: PluginHost = { ...base, channel: botChannel(base.runtime) };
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
