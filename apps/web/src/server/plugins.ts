import type { Server } from "node:http";
import { logger } from "@groot/core/logger";
import type { McpCaller } from "@groot/core/mcp/mcp.routes";
import type { BrowserSession } from "@tiny-agents/browser-sdk";
import type { AgentHooks, AgentRuntime, Capability, ToolImage } from "@tiny-agents/agent";
import type { ModelProvider } from "@tiny-agents/models";
import {
  checkPlugins,
  hooksOf,
  readSlot,
  type Channel,
  type Listeners,
  type Plugin,
  type Slot,
  type ToolsetDefaults,
} from "@tiny-agents/plugin";
import type { AppEnv } from "./env";
import type { FeatureName } from "../shared/api/options";
import { featureOn } from "./api/options/features";
import type { Feature } from "./api/features";
import type { SideCaller } from "./api/bots/side-call";
import type { ConversationOwner } from "./api/bots/bots.owner";
import { botChannel } from "./api/bots/bots.channel";
import { assistantsPlugin } from "../core-plugins/assistants/plugin";
import { artifactsPlugin } from "../core-plugins/artifacts/plugin";
import { connectionsPlugin } from "../core-plugins/connections/plugin";
import { browserPlugin } from "../core-plugins/browser/plugin";
import { computerPlugin } from "../core-plugins/computer/plugin";
import { memoryPlugin } from "../core-plugins/memory/plugin";
import { pastChatsPlugin } from "../core-plugins/past-chats/plugin";
import { pluginBuilderPlugin } from "../core-plugins/plugin-builder/plugin";
import { routinesPlugin } from "../core-plugins/routines/plugin";
import { sandboxPlugin } from "../core-plugins/sandbox/plugin";
import { localSandboxPlugin } from "../core-plugins/local-sandbox/plugin";
import { vmSandboxPlugin } from "../core-plugins/vm-sandbox/plugin";
import { microvmSandboxPlugin } from "../core-plugins/microvm-sandbox/plugin";
import { t3codePlugin } from "../core-plugins/t3code/plugin";
import { instaboxSandboxPlugin } from "../core-plugins/instabox-sandbox/plugin";
import { exedevSandboxPlugin } from "../core-plugins/exedev-sandbox/plugin";
import { localBrowserPlugin } from "../core-plugins/local-browser/plugin";
import { cdpBrowserPlugin } from "../core-plugins/cdp-browser/plugin";
import { sandboxBrowserPlugin } from "../core-plugins/sandbox-browser/plugin";
import { cliPlugin } from "../core-plugins/cli/plugin";
import { ownChromePlugin } from "../core-plugins/own-chrome/plugin";
import { skillsPlugin } from "../core-plugins/skills/plugin";
import { selfHealPlugin } from "../core-plugins/self-heal/plugin";
import { tasksPlugin } from "../core-plugins/tasks/plugin";
import { webPlugin } from "../core-plugins/web/plugin";

export interface PluginHost {
  runtime: AgentRuntime;
  sideCaller: SideCaller | undefined;
  channel: Channel;
}

export interface McpToolResult {
  text: string;
  images?: readonly ToolImage[];
  isError?: boolean;
  pending?: "approval" | "running";
}

export interface McpToolOffer {
  name: string;
  description: string;
  inputSchema: { type: "object"; [key: string]: unknown };
  readOnly: boolean;
  call(args: Record<string, unknown>, options: { signal: AbortSignal }): Promise<McpToolResult>;
}

type PluginSurface = Omit<Feature, "name" | "routes"> & {
  routes?: NonNullable<Feature["routes"]> | readonly NonNullable<Feature["routes"]>[];
  attach?: (server: Server) => { close(): void };
  ownsConversation?: (conversation: string) => Promise<ConversationOwner | undefined>;
  prepareBrowser?: (profile: string, session: BrowserSession) => Promise<void>;
  mcpTools?: (caller: McpCaller) => Promise<readonly McpToolOffer[]>;
};

export interface ToolsetInput {
  env: AppEnv;
}

export type AppPlugin = Plugin<PluginHost, PluginSurface, ToolsetInput, FeatureName>;

export function plugins(): readonly AppPlugin[] {
  return checkPlugins(builtInPlugins());
}

function builtInPlugins(): readonly AppPlugin[] {
  return [
    skillsPlugin,
    memoryPlugin,
    pastChatsPlugin,
    pluginBuilderPlugin,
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
    ownChromePlugin,
    browserPlugin,
    t3codePlugin,
    computerPlugin,
    connectionsPlugin,
    assistantsPlugin,
    cliPlugin,
    selfHealPlugin,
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

function pluginGifts<Value>(from: Slot<Value>, list: readonly AppPlugin[] = plugins()): Value[] {
  return readSlot(list, from).map((given) => given.value);
}

export function distinctGifts<Value extends { id: string }>(
  from: Slot<Value>,
  what: string,
  list: readonly AppPlugin[] = plugins(),
): Value[] {
  const seen = new Set<string>();
  const values = pluginGifts(from, list);
  for (const value of values) {
    if (seen.has(value.id)) throw new Error(`Two plugins offer the ${what} "${value.id}".`);
    seen.add(value.id);
  }
  return values;
}

export async function prepareBrowser(profile: string, session: BrowserSession): Promise<void> {
  for (const plugin of plugins()) await plugin.surface?.prepareBrowser?.(profile, session);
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
