import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { errorText } from "@tiny-agents/std";
import {
  OWNER_PLUGIN_PAGE_FILE,
  OWNER_PLUGIN_SERVER_FILE,
} from "../../../shared/api/owner-plugins";
import { compileOwnerPluginPage } from "./owner-plugins.compile";
import type { ScannedPlugin } from "./owner-plugins.scan";

type OwnerPluginFetch = (request: Request) => Response | Promise<Response>;

export interface RunningOwnerPlugin {
  id: string;
  hash: string;
  handle: OwnerPluginFetch | null;
  page: string | null;
  error: string | null;
}

export interface OwnerPluginPorts {
  importModule(file: string): Promise<unknown>;
  compilePage(file: string): Promise<string>;
}

export const NODE_PORTS: OwnerPluginPorts = {
  importModule: (file) => import(pathToFileURL(file).href),
  compilePage: compileOwnerPluginPage,
};

function serverHalf(id: string, loaded: unknown): OwnerPluginFetch {
  const plugin = (loaded as { default?: unknown } | null)?.default;
  const handler = (plugin as { fetch?: unknown } | null)?.fetch;
  if (typeof handler !== "function") {
    throw new Error(
      `${id}/${OWNER_PLUGIN_SERVER_FILE} must default-export an object with a fetch(request) function.`,
    );
  }
  return (request) => (handler as OwnerPluginFetch).call(plugin, request);
}

function copyOut(scanned: ScannedPlugin): string {
  const root = mkdtempSync(path.join(tmpdir(), `tiny-agents-plugin-${scanned.id}-`));
  for (const file of scanned.files) {
    const target = path.join(root, file.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.text);
  }
  return root;
}

async function loadOwnerPlugin(
  scanned: ScannedPlugin,
  ports: OwnerPluginPorts,
): Promise<RunningOwnerPlugin> {
  const base = { id: scanned.id, hash: scanned.hash };
  if (scanned.problem) return { ...base, handle: null, page: null, error: scanned.problem };
  const has = (name: string) => scanned.files.some((file) => file.path === name);
  if (!has(OWNER_PLUGIN_SERVER_FILE) && !has(OWNER_PLUGIN_PAGE_FILE)) {
    return {
      ...base,
      handle: null,
      page: null,
      error: `It has neither ${OWNER_PLUGIN_SERVER_FILE} nor ${OWNER_PLUGIN_PAGE_FILE}.`,
    };
  }
  try {
    const root = copyOut(scanned);
    const handle = has(OWNER_PLUGIN_SERVER_FILE)
      ? serverHalf(scanned.id, await ports.importModule(path.join(root, OWNER_PLUGIN_SERVER_FILE)))
      : null;
    const page = has(OWNER_PLUGIN_PAGE_FILE)
      ? await ports.compilePage(path.join(root, OWNER_PLUGIN_PAGE_FILE))
      : null;
    return { ...base, handle, page, error: null };
  } catch (error) {
    return { ...base, handle: null, page: null, error: errorText(error) };
  }
}

export interface SyncInput {
  scanned: readonly ScannedPlugin[];
  approved: Readonly<Record<string, string>>;
  builtIn: readonly string[];
  running: Map<string, RunningOwnerPlugin>;
  ports: OwnerPluginPorts;
}

export async function syncOwnerPlugins(input: SyncInput): Promise<void> {
  const { scanned, approved, builtIn, running, ports } = input;
  const wanted = new Map(
    scanned.filter((plugin) => approved[plugin.id] === plugin.hash).map((p) => [p.id, p]),
  );
  for (const id of [...running.keys()]) {
    if (approved[id] !== running.get(id)!.hash) running.delete(id);
  }
  for (const [id, plugin] of wanted) {
    if (running.get(id)?.hash === plugin.hash) continue;
    running.set(
      id,
      builtIn.includes(id)
        ? {
            id,
            hash: plugin.hash,
            handle: null,
            page: null,
            error: `A built-in plugin is already called "${id}". Rename the folder.`,
          }
        : await loadOwnerPlugin(plugin, ports),
    );
  }
}
