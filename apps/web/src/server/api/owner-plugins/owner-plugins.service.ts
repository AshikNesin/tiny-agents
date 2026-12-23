import path from "node:path";
import { Boom } from "@groot/core/errors";
import {
  OWNER_PLUGIN_PAGE_FILE,
  OWNER_PLUGIN_SERVER_FILE,
  type OwnerPlugin,
  type OwnerPluginPage,
  type OwnerPlugins,
  type OwnerPluginStatus,
} from "../../../shared/api/owner-plugins";
import { app } from "../../app-root";
import { ownerPluginsDir } from "../../env";
import { pluginIds } from "../../plugins";
import {
  NODE_PORTS,
  syncOwnerPlugins,
  type OwnerPluginPorts,
  type RunningOwnerPlugin,
} from "./owner-plugins.load";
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

export async function refreshOwnerPlugins(host: OwnerPluginHost): Promise<ScannedPlugin[]> {
  const scanned = scanOwnerPlugins(host.dir);
  await syncOwnerPlugins({
    scanned,
    approved: approvedOwnerPlugins(),
    builtIn: pluginIds(),
    running: app().ownerPlugins,
    ports: host.ports,
  });
  return scanned;
}

function statusOf(scanned: ScannedPlugin, running: RunningOwnerPlugin | undefined) {
  if (!running) return "waiting" satisfies OwnerPluginStatus;
  if (running.hash !== scanned.hash) return "changed" satisfies OwnerPluginStatus;
  return running.error ? "failed" : "running";
}

function view(
  scanned: ScannedPlugin,
  running: RunningOwnerPlugin | undefined,
  approval: OwnerPluginApproval | undefined,
): OwnerPlugin {
  const has = (name: string) => scanned.files.some((file) => file.path === name);
  return {
    id: scanned.id,
    status: statusOf(scanned, running),
    hash: scanned.hash,
    runningHash: running?.hash ?? null,
    error: running?.error ?? scanned.problem,
    server: has(OWNER_PLUGIN_SERVER_FILE),
    page: has(OWNER_PLUGIN_PAGE_FILE),
    files: scanned.files,
    approved: approval && approval.hash !== scanned.hash ? approval.files : null,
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
  approveOwnerPlugin(id, hash, found.files);
  return viewOwnerPlugins(host);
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
