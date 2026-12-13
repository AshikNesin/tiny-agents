import type { Server } from "node:http";
import { logger } from "@groot/core/logger";
import type { McpCaller } from "@groot/core/mcp/mcp.routes";
import type { AgentHooks, AgentRuntime, Capability, HarnessPlugin } from "@tiny-agents/agent";
import type { ModelConfig, ModelProvider, ProviderKindRules } from "@tiny-agents/models";
import type { CodeWorker, HarnessHost, HarnessInstance } from "@tiny-agents/code/server";
import {
  checkPlugins,
  hooksOf,
  type Channel,
  type Listeners,
  type Plugin,
  type ToolsetDefaults,
} from "@tiny-agents/plugin";
import { appEnv, type AppEnv } from "./env";
import type { FeatureName } from "../shared/api/options";
import { featureOn } from "./api/options/features";
import type { Feature } from "./api/features";
import type { SideCaller } from "./api/bots/side-call";
import type { ConversationOwner } from "./api/bots/bots.owner";
import type { AppSandboxPlace } from "./api/sandbox/sandbox-place";
import type { AppBrowserPlace } from "./api/bots/browser-place";
import type { PlaceOptionDef } from "./api/options/options";
import { botChannel } from "./api/bots/bots.channel";
import { assistantsPlugin } from "./api/assistants/assistants.plugin";
import { artifactsPlugin } from "./api/artifacts/artifacts.plugin";
import { codePlugin } from "./api/code/code.plugin";
import { connectionsPlugin } from "./api/connections/connections.plugin";
import { browserPlugin } from "./api/live/browser.plugin";
import { claudeCodePlugin } from "./api/claude-code/claude-code.plugin";
import { computerPlugin } from "./api/live/computer.plugin";
import { memoryPlugin } from "./api/memories/memories.plugin";
import { pastChatsPlugin } from "./api/past-chats/past-chats.plugin";
import { pullsPlugin } from "./api/pulls/pulls.plugin";
import { reviewsPlugin } from "./api/reviews/reviews.plugin";
import { routinesPlugin } from "./api/routines/routines.plugin";
import { sandboxPlugin } from "./api/sandbox/sandbox.plugin";
import { localSandboxPlugin } from "./api/local-sandbox/local-sandbox.plugin";
import { vmSandboxPlugin } from "./api/vm-sandbox/vm-sandbox.plugin";
import { microvmSandboxPlugin } from "./api/microvm-sandbox/microvm-sandbox.plugin";
import { ampPlugin } from "./api/amp/amp.plugin";
import { t3codePlugin } from "./api/t3code/t3code.plugin";
import { instaboxSandboxPlugin } from "./api/instabox-sandbox/instabox-sandbox.plugin";
import { exedevSandboxPlugin } from "./api/exedev-sandbox/exedev-sandbox.plugin";
import { localBrowserPlugin } from "./api/local-browser/local-browser.plugin";
import { cdpBrowserPlugin } from "./api/cdp-browser/cdp-browser.plugin";
import { sandboxBrowserPlugin } from "./api/sandbox-browser/sandbox-browser.plugin";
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

export interface WorkerSignIn {
  tokenSetting: string;
  server(setting: (key: string) => string | undefined): string | undefined;
}

export interface CodeWorkerOffer {
  id: string;
  options?: Readonly<Record<string, PlaceOptionDef>>;
  signIn?: WorkerSignIn;
  create(input: { setting(key: string): string | undefined }): CodeWorker;
}

export interface McpToolOffer {
  name: string;
  description: string;
  inputSchema: { type: "object"; [key: string]: unknown };
  readOnly: boolean;
  call(
    args: Record<string, unknown>,
    options: { signal: AbortSignal },
  ): Promise<{ text: string; isError?: boolean }>;
}

type PluginSurface = Omit<Feature, "name" | "routes"> & {
  routes?: NonNullable<Feature["routes"]> | readonly NonNullable<Feature["routes"]>[];
  codeHarness?: (input: CodeHarnessInput) => HarnessInstance | undefined;
  codeWorker?: CodeWorkerOffer;
  providerKinds?: readonly ProviderKindRules[];
  terminalLines?: () => Readonly<Record<string, string>>;
  attach?: (server: Server) => { close(): void };
  ownsConversation?: (conversation: string) => Promise<ConversationOwner | undefined>;
  sandboxPlace?: AppSandboxPlace;
  browserPlace?: AppBrowserPlace;
  mcpTools?: (caller: McpCaller) => Promise<readonly McpToolOffer[]>;
};

export interface ToolsetInput {
  env: AppEnv;
  config: ModelConfig;
}

export type AppPlugin = Plugin<PluginHost, PluginSurface, ToolsetInput, FeatureName>;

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
  return checkPlugins([...builtInPlugins(), ...chosenOptIns(env)]);
}

function builtInPlugins(): readonly AppPlugin[] {
  return [
    skillsPlugin,
    memoryPlugin,
    pastChatsPlugin,
    tasksPlugin,
    routinesPlugin,
    artifactsPlugin,
    webPlugin,
    sandboxPlugin,
    vmSandboxPlugin,
    microvmSandboxPlugin,
    instaboxSandboxPlugin,
    exedevSandboxPlugin,
    localSandboxPlugin,
    localBrowserPlugin,
    cdpBrowserPlugin,
    sandboxBrowserPlugin,
    browserPlugin,
    codePlugin,
    ampPlugin,
    t3codePlugin,
    computerPlugin,
    pullsPlugin,
    reviewsPlugin,
    connectionsPlugin,
    assistantsPlugin,
  ];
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

function pluginOn(plugin: AppPlugin): boolean {
  return plugin.feature === undefined || featureOn(plugin.feature);
}

export function pluginToolsets(
  input: ToolsetInput,
  list: readonly AppPlugin[] = plugins(),
): Capability[] {
  return list.filter(pluginOn).flatMap((plugin) => [...(plugin.toolsets?.(input) ?? [])]);
}

export function reinstallPluginToolsets(
  runtime: Pick<AgentRuntime, "installCapability" | "uninstallCapability">,
  input: ToolsetInput,
  list: readonly AppPlugin[] = plugins(),
): void {
  for (const plugin of list) {
    const on = pluginOn(plugin);
    for (const toolset of plugin.toolsets?.(input) ?? []) {
      runtime.uninstallCapability(toolset.id);
      if (on) runtime.installCapability(toolset);
    }
  }
}

export function pluginDefaultToolsets(
  chat: keyof ToolsetDefaults,
  list: readonly AppPlugin[] = plugins(),
): string[] {
  return list.filter(pluginOn).flatMap((plugin) => [...(plugin.defaults?.[chat] ?? [])]);
}

export function attachPlugins(
  server: Server,
  list: readonly AppPlugin[] = plugins(),
): { close(): void } {
  const attached = list.flatMap((plugin) => plugin.surface?.attach?.(server) ?? []);
  return {
    close() {
      for (const one of attached) one.close();
    },
  };
}

export async function pluginConversationOwner(
  conversation: string,
  list: readonly AppPlugin[] = plugins(),
): Promise<ConversationOwner | undefined> {
  for (const plugin of list) {
    const owner = await plugin.surface?.ownsConversation?.(conversation);
    if (owner) return owner;
  }
  return undefined;
}

export async function pluginMcpTools(
  caller: McpCaller,
  reserved: ReadonlySet<string>,
  list: readonly AppPlugin[] = plugins(),
): Promise<McpToolOffer[]> {
  const offered: McpToolOffer[] = [];
  const taken = new Set(reserved);
  for (const plugin of list) {
    if (!pluginOn(plugin) || !plugin.surface?.mcpTools) continue;
    for (const tool of await plugin.surface.mcpTools(caller)) {
      if (taken.has(tool.name)) {
        logger.warn(
          { plugin: plugin.id, tool: tool.name },
          "A plugin offered an MCP tool whose name is already taken; leaving it out",
        );
        continue;
      }
      taken.add(tool.name);
      offered.push(tool);
    }
  }
  return offered;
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

export function pluginCodeWorkers(
  env: AppEnv = appEnv(),
  list: readonly AppPlugin[] = plugins(env),
): CodeWorkerOffer[] {
  return list.flatMap((plugin) => plugin.surface?.codeWorker ?? []);
}

export interface ProviderKindOwner {
  plugin: string;
  on: boolean;
  rules: ProviderKindRules;
}

export function pluginProviderKinds(
  known: readonly AppPlugin[] = [...builtInPlugins(), ...optInPlugins()],
  running: readonly AppPlugin[] = plugins(),
): ProviderKindOwner[] {
  const on = new Set(running.map((plugin) => plugin.id));
  return known.flatMap((plugin) =>
    (plugin.surface?.providerKinds ?? []).map((rules) => ({
      plugin: plugin.id,
      on: on.has(plugin.id),
      rules,
    })),
  );
}

function distinctPlaces<Place extends { id: string }>(socket: string, places: Place[]): Place[] {
  const seen = new Set<string>();
  for (const place of places) {
    if (seen.has(place.id)) throw new Error(`Two plugins offer the ${socket} place "${place.id}".`);
    seen.add(place.id);
  }
  return places;
}

export function pluginSandboxPlaces(list: readonly AppPlugin[] = plugins()): AppSandboxPlace[] {
  return distinctPlaces(
    "sandbox",
    list.flatMap((plugin) => plugin.surface?.sandboxPlace ?? []),
  );
}

export function pluginBrowserPlaces(list: readonly AppPlugin[] = plugins()): AppBrowserPlace[] {
  return distinctPlaces(
    "browser",
    list.flatMap((plugin) => plugin.surface?.browserPlace ?? []),
  );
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

export function pluginHooks(list: readonly AppPlugin[] = plugins()): AgentHooks[] {
  return hooksOf(list);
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
