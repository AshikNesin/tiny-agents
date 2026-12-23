import { existsSync } from "node:fs";
import path from "node:path";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import type { Listeners } from "@tiny-agents/plugin";
import { createPluginToolsToolkit, pluginToolName, type PluginTool } from "@tiny-agents/agent";
import {
  OWNER_PLUGIN_PAGE_FILE,
  OWNER_PLUGIN_SERVER_FILE,
  type OwnerPlugin,
  type OwnerPluginFile,
  type OwnerPluginPage,
  type OwnerPlugins,
  type OwnerPluginStatus,
} from "../../../shared/api/owner-plugins";
import { app } from "../../app-root";
import { appEnv, ownerPluginsDir } from "../../env";
import { pluginIds, replaceBuiltInPlugins } from "../../plugins";
import {
  loadOwnerPlugin,
  NODE_PORTS,
  syncOwnerPlugins,
  type OwnerPluginEvent,
  type OwnerPluginPorts,
  type RunningOwnerPlugin,
} from "./owner-plugins.load";
import { earlierVersions, keepVersion } from "./owner-plugins.history";
import { scanOwnerPlugins, type ScannedPlugin } from "./owner-plugins.scan";
import {
  approvedOwnerPlugins,
  approveOwnerPlugin,
  switchOffOwnerPlugin,
  type OwnerPluginApproval,
} from "./owner-plugins.store";

export interface OwnerPluginHost {
  dir: string;
  ports: OwnerPluginPorts;
}

export function ownerPluginHost(): OwnerPluginHost {
  return app().ownerPluginHost ?? { dir: path.resolve(ownerPluginsDir()), ports: NODE_PORTS };
}

export function shippedPluginFiles(host: OwnerPluginHost): Map<string, OwnerPluginFile[]> {
  return new Map(
    pluginIds().flatMap((id) => {
      const files = host.ports.builtInFiles(id);
      return files ? [[id, files] as const] : [];
    }),
  );
}

const folderExists = (host: OwnerPluginHost, id: string) => existsSync(path.join(host.dir, id));

export async function refreshOwnerPlugins(host: OwnerPluginHost): Promise<ScannedPlugin[]> {
  const scanned = scanOwnerPlugins(host.dir);
  await syncOwnerPlugins({
    scanned,
    approved: approvedOwnerPlugins(),
    builtIn: pluginIds(),
    running: app().ownerPlugins,
    ports: host.ports,
    folderExists: (id) => folderExists(host, id),
  });
  await replaceBuiltIns();
  giveToolsToBots();
  return scanned;
}

async function replaceBuiltIns(): Promise<void> {
  const running = app().ownerPlugins;
  const wanted = new Map(
    [...running.values()]
      .filter((plugin) => plugin.replaces !== null)
      .map((plugin) => [plugin.id, plugin.replaces]),
  );
  const failed = await replaceBuiltInPlugins(wanted, appEnv);
  for (const [id, error] of failed) {
    const plugin = running.get(id);
    if (plugin) running.set(id, { ...plugin, replaces: null, error });
  }
}

export function ownerPluginTools(): PluginTool[] {
  return [...app().ownerPlugins.values()].flatMap((plugin) => plugin.tools);
}

export function giveToolsToBots(): void {
  const { runtime, ownerPlugins, ownerPluginToolsGiven: given } = app();
  if (!runtime) return;
  const key = [...ownerPlugins.values()].map((plugin) => `${plugin.id}:${plugin.hash}`).join(",");
  if (given?.runtime === runtime && given.key === key) return;
  runtime.installCapability(createPluginToolsToolkit(ownerPluginTools()));
  app().ownerPluginToolsGiven = { runtime, key };
}

function hear(event: OwnerPluginEvent, payload: unknown): void {
  for (const plugin of app().ownerPlugins.values()) {
    const listener = plugin.on[event];
    if (!listener) continue;
    void Promise.resolve()
      .then(() => listener(payload))
      .catch((error: unknown) =>
        logger.warn({ error, plugin: plugin.id, event }, "An owner plugin's listener failed"),
      );
  }
}

const listens = (event: OwnerPluginEvent) =>
  [...app().ownerPlugins.values()].some((plugin) => plugin.on[event]);

export function ownerPluginListeners(): Listeners {
  return {
    "message.received": ({ conversationId, text }) =>
      hear("message.received", { conversationId, text }),
    "tool.finished": ({ conversationId, name, isError }) =>
      hear("tool.finished", { conversationId, name, isError }),
    "turn.ended": async ({ conversationId, chat }) => {
      if (!listens("turn.ended")) return;
      const reply = (await chat()).messages.findLast((message) => message.role === "assistant");
      hear("turn.ended", { conversationId, reply: reply?.text ?? "" });
    },
  };
}

export function stopOwnerPlugins(): void {
  for (const plugin of app().ownerPlugins.values()) plugin.stop();
  app().ownerPlugins.clear();
}

function statusOf(scanned: ScannedPlugin, running: RunningOwnerPlugin | undefined) {
  if (!running) return "waiting" satisfies OwnerPluginStatus;
  if (running.hash !== scanned.hash) return "changed" satisfies OwnerPluginStatus;
  return running.error ? "failed" : "running";
}

const unrun = (scanned: ScannedPlugin, approval: OwnerPluginApproval | undefined) =>
  approval !== undefined && approval.files !== null && approval.hash !== scanned.hash;

function keepRunningVersion(id: string, next: string): void {
  const approval = approvedOwnerPlugins()[id];
  if (!approval) {
    if (pluginIds().includes(id)) keepVersion(id, []);
    return;
  }
  if (approval.files && approval.hash !== next) keepVersion(id, approval.files);
}

function view(
  scanned: ScannedPlugin,
  running: RunningOwnerPlugin | undefined,
  approval: OwnerPluginApproval | undefined,
): OwnerPlugin {
  const has = (name: string) => scanned.files.some((file) => file.path === name);
  const builtIn = pluginIds().includes(scanned.id);
  return {
    id: scanned.id,
    status: statusOf(scanned, running),
    hash: scanned.hash,
    runningHash: running?.hash ?? null,
    error: running?.error ?? scanned.problem,
    server: !builtIn && has(OWNER_PLUGIN_SERVER_FILE),
    page: builtIn || has(OWNER_PLUGIN_PAGE_FILE),
    builtIn,
    files: scanned.files,
    tools: (running?.tools ?? []).map((tool) => pluginToolName(tool.plugin, tool.name)),
    approved: approval && approval.hash !== scanned.hash ? approval.files : null,
    undoable: unrun(scanned, approval) || earlierVersions(scanned.id).length > 0,
  };
}

export async function viewOwnerPlugins(host: OwnerPluginHost): Promise<OwnerPlugins> {
  const scanned = await refreshOwnerPlugins(host);
  const running = app().ownerPlugins;
  const approved = approvedOwnerPlugins();
  return {
    folder: host.dir,
    plugins: scanned.map((plugin) => view(plugin, running.get(plugin.id), approved[plugin.id])),
  };
}

export async function approve(host: OwnerPluginHost, id: string, hash: string) {
  const found = scanOwnerPlugins(host.dir).find((plugin) => plugin.id === id);
  if (!found) throw Boom.notFound(`No plugin folder is called "${id}"`);
  if (found.hash !== hash) {
    throw Boom.conflict("The plugin's files changed after you opened them. Read them again.");
  }
  keepRunningVersion(id, hash);
  approveOwnerPlugin(id, hash, found.files);
  return viewOwnerPlugins(host);
}

const FOLDER_GONE = "its folder is no longer there";

export async function runIfItLoads(
  host: OwnerPluginHost,
  id: string,
  earlier: "keep" | "drop",
): Promise<string | null> {
  const found = scanOwnerPlugins(host.dir).find((plugin) => plugin.id === id);
  if (!found) return FOLDER_GONE;
  const running = app().ownerPlugins;
  if (running.get(id)?.hash === found.hash && approvedOwnerPlugins()[id]?.hash === found.hash) {
    return running.get(id)!.error;
  }
  const loaded = await loadOwnerPlugin(found, pluginIds().includes(id), host.ports);
  if (!folderExists(host, id)) {
    loaded.stop();
    return FOLDER_GONE;
  }
  if (loaded.error !== null) return loaded.error;
  const before = running.get(id);
  before?.stop();
  running.set(id, loaded);
  await replaceBuiltIns();
  if (!running.has(id)) return FOLDER_GONE;
  const error = running.get(id)?.error ?? null;
  if (error !== null) {
    if (before) running.set(id, before);
    else running.delete(id);
    await replaceBuiltIns();
    return error;
  }
  if (earlier === "keep") keepRunningVersion(id, found.hash);
  approveOwnerPlugin(id, found.hash, found.files);
  giveToolsToBots();
  return null;
}

export async function switchOff(host: OwnerPluginHost, id: string) {
  switchOffOwnerPlugin(id);
  return viewOwnerPlugins(host);
}

export function ownerPluginPages(): OwnerPluginPage[] {
  return [...app().ownerPlugins.values()]
    .filter((plugin) => plugin.page !== null)
    .map(({ id, hash }) => ({ id, hash }));
}

export function runningOwnerPlugin(id: string): RunningOwnerPlugin {
  const plugin = app().ownerPlugins.get(id);
  if (!plugin) throw Boom.notFound(`No plugin called "${id}" is running`);
  return plugin;
}
