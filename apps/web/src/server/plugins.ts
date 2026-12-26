import type { Server } from "node:http";
import { logger } from "@groot/core/logger";
import type { McpCaller } from "@groot/core/mcp/mcp.routes";
import type { BrowserSession } from "@tiny-agents/browser-sdk";
import type { AgentHooks, AgentRuntime, Capability, ToolImage } from "@tiny-agents/agent";
import type { ModelProvider } from "@groot/ai";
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
import { Hono, type MiddlewareHandler } from "hono";
import type { AppEnv as HonoEnv } from "@groot/core/types";
import { errorText } from "@tiny-agents/std";
import { app } from "./app-root";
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
import { backupPlugin } from "../core-plugins/backup/plugin";
import { observabilityPlugin } from "../core-plugins/observability/plugin";
import { dictationPlugin } from "../core-plugins/dictation/plugin";
import { callsPlugin } from "../core-plugins/calls/plugin";
import { vaultPlugin } from "../core-plugins/vault/plugin";
import { terminalPlugin } from "../core-plugins/terminal/plugin";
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
  const replaced = app().builtInReplacements;
  return checkPlugins(builtInPlugins().map((plugin) => replaced.get(plugin.id) ?? plugin));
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
    terminalPlugin,
    vaultPlugin,
    backupPlugin,
    observabilityPlugin,
    dictationPlugin,
    callsPlugin,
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
  swap(plugin: AppPlugin): Promise<void>;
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
  const stops = new Map<string, () => void | Promise<void>>();
  const begin = (plugin: AppPlugin) => {
    const started = plugin.start?.(host);
    if (started?.on) listeners.push({ id: plugin.id, on: started.on });
    if (started?.stop) stops.set(plugin.id, started.stop);
  };
  const end = async (id: string) => {
    const heard = listeners.findIndex((one) => one.id === id);
    if (heard >= 0) listeners.splice(heard, 1);
    const stop = stops.get(id);
    stops.delete(id);
    try {
      await stop?.();
    } catch (error) {
      logger.warn({ error, plugin: id }, "A plugin failed to stop");
    }
  };
  for (const plugin of list) begin(plugin);
  return {
    listeners,
    async swap(plugin) {
      await end(plugin.id);
      begin(plugin);
    },
    async stop() {
      for (const id of [...stops.keys()].reverse()) await end(id);
    },
  };
}

const UNREPLACEABLE = "plugin-builder";

function replacementOf(id: string, given: unknown): AppPlugin {
  if (id === UNREPLACEABLE) {
    throw new Error(
      `The server half of "${id}" loads the other plugins, so it cannot be replaced.`,
    );
  }
  const plugin = given as AppPlugin;
  checkPlugins([plugin]);
  if (plugin.id !== id) throw new Error(`It exports the plugin "${plugin.id}", not "${id}".`);
  return plugin;
}

export async function replaceBuiltInPlugins(
  wanted: ReadonlyMap<string, unknown>,
  env: () => AppEnv,
): Promise<Map<string, string>> {
  const { builtInReplacements: replaced, runtime, startedPlugins } = app();
  const failed = new Map<string, string>();
  const put = async (id: string, next: AppPlugin | undefined) => {
    const old = plugins().find((plugin) => plugin.id === id);
    if (!old) throw new Error(`No built-in plugin is called "${id}".`);
    const input = { env: env() };
    if (runtime)
      for (const toolset of old.toolsets?.(input) ?? []) runtime.uninstallCapability(toolset.id);
    if (next) replaced.set(id, next);
    else replaced.delete(id);
    const now = plugins().find((plugin) => plugin.id === id)!;
    await startedPlugins?.swap(now);
    if (runtime) reinstallPluginToolsets(runtime, input, [now]);
  };
  for (const id of new Set([...replaced.keys(), ...wanted.keys()])) {
    if (replaced.get(id) === wanted.get(id)) continue;
    try {
      await put(id, wanted.has(id) ? replacementOf(id, wanted.get(id)) : undefined);
    } catch (error) {
      failed.set(id, errorText(error));
      if (replaced.has(id)) {
        await put(id, undefined).catch((back: unknown) =>
          logger.error({ error: back, plugin: id }, "The shipped plugin could not be put back"),
        );
      }
    }
  }
  return failed;
}

const NO_ROUTE = "x-tiny-agents-no-route";

function routersOf(plugin: AppPlugin, guards: readonly MiddlewareHandler<HonoEnv>[]) {
  const { replacedRouters: routers } = app();
  const made = routers.get(plugin);
  if (made) return made;
  const blank = () => {
    const router = new Hono<HonoEnv>().basePath("/api/v1");
    router.notFound(() => new Response(null, { status: 404, headers: { [NO_ROUTE]: "1" } }));
    router.onError((error) => {
      throw error;
    });
    return router;
  };
  const { surface } = plugin;
  const routes = [surface?.routes ?? []].flat();
  let signedIn: Hono<HonoEnv> | null = null;
  if (routes.length > 0) {
    signedIn = blank();
    for (const guard of guards) signedIn.use(guard);
    for (const one of routes) signedIn.route(surface?.at ?? "/", one);
  }
  const open = surface?.open ? blank().route(surface.openAt ?? "/", surface.open) : null;
  const both = { open, signedIn };
  routers.set(plugin, both);
  return both;
}

export interface ReplacedRouters {
  open: Hono<HonoEnv> | null;
  signedIn: Hono<HonoEnv> | null;
}

export function replacedRoutes(
  kind: "open" | "signedIn",
  guards: readonly MiddlewareHandler<HonoEnv>[],
): MiddlewareHandler<HonoEnv> {
  return async (context, next) => {
    for (const plugin of app().builtInReplacements.values()) {
      const router = routersOf(plugin, guards)[kind];
      if (!router) continue;
      const response = await router.fetch(context.req.raw.clone(), context.env);
      if (!response.headers.has(NO_ROUTE)) return response;
    }
    return next();
  };
}
