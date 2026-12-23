import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { PluginTool } from "@tiny-agents/agent";
import { errorText } from "@tiny-agents/std";
import {
  OWNER_PLUGIN_PAGE_FILE,
  OWNER_PLUGIN_SERVER_FILE,
  type OwnerPluginFile,
} from "../../../shared/api/owner-plugins";
import { ownerPluginStore, type OwnerPluginStore } from "./owner-plugins.data";
import {
  compileOwnerPluginPage,
  ownerPluginPageProblems,
  ownerPluginSyntaxProblem,
} from "./owner-plugins.compile";
import type { OwnerPluginApproval } from "./owner-plugins.store";
import type { ScannedPlugin } from "./owner-plugins.scan";

type OwnerPluginFetch = (request: Request) => Response | Promise<Response>;

interface OwnerPluginContext {
  store: OwnerPluginStore;
}

export interface RunningOwnerPlugin {
  id: string;
  hash: string;
  handle: OwnerPluginFetch | null;
  tools: PluginTool[];
  page: string | null;
  error: string | null;
}

export interface OwnerPluginPorts {
  importModule(file: string): Promise<unknown>;
  compilePage(file: string): Promise<string>;
  syntaxProblem(file: OwnerPluginFile): Promise<string | null>;
  pageProblems(root: string): Promise<string[]>;
}

export const NODE_PORTS: OwnerPluginPorts = {
  importModule: (file) => import(pathToFileURL(file).href),
  compilePage: compileOwnerPluginPage,
  syntaxProblem: ownerPluginSyntaxProblem,
  pageProblems: ownerPluginPageProblems,
};

const TOOL_NAME = /^[a-z][a-z0-9_]*$/;
const MAX_TOOLS = 20;

function toolsOf(id: string, given: unknown, context: OwnerPluginContext): PluginTool[] {
  if (given === undefined) return [];
  if (!Array.isArray(given) || given.length > MAX_TOOLS) {
    throw new Error(
      `${id}/${OWNER_PLUGIN_SERVER_FILE}: tools must be a list of at most ${MAX_TOOLS} tools.`,
    );
  }
  return given.map((entry: unknown, index) => {
    const { name, description, parameters, run } = (entry ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || !TOOL_NAME.test(name)) {
      throw new Error(
        `${id}/${OWNER_PLUGIN_SERVER_FILE}: tool ${index + 1} needs a name of lowercase letters, digits and underscores.`,
      );
    }
    if (typeof description !== "string" || description.trim() === "") {
      throw new Error(`${id}/${OWNER_PLUGIN_SERVER_FILE}: the tool "${name}" needs a description.`);
    }
    if (typeof run !== "function") {
      throw new Error(
        `${id}/${OWNER_PLUGIN_SERVER_FILE}: the tool "${name}" needs a run(args) function.`,
      );
    }
    if (parameters !== undefined && (typeof parameters !== "object" || parameters === null)) {
      throw new Error(
        `${id}/${OWNER_PLUGIN_SERVER_FILE}: the parameters of the tool "${name}" must be a JSON Schema object.`,
      );
    }
    return {
      plugin: id,
      name,
      description,
      parameters: (parameters as Record<string, unknown> | undefined) ?? { type: "object" },
      run: (args) =>
        (run as (args: unknown, context: OwnerPluginContext) => unknown).call(entry, args, context),
    };
  });
}

function serverHalf(
  id: string,
  loaded: unknown,
): { handle: OwnerPluginFetch | null; tools: PluginTool[] } {
  const plugin = (loaded as { default?: unknown } | null)?.default;
  const parts = (typeof plugin === "object" && plugin !== null ? plugin : {}) as {
    fetch?: unknown;
    tools?: unknown;
  };
  const context: OwnerPluginContext = { store: ownerPluginStore(id) };
  const tools = toolsOf(id, parts.tools, context);
  if (typeof parts.fetch !== "function" && tools.length === 0) {
    throw new Error(
      `${id}/${OWNER_PLUGIN_SERVER_FILE} must default-export an object with a fetch(request) function, a tools list, or both.`,
    );
  }
  const handler = parts.fetch;
  return {
    handle:
      typeof handler === "function"
        ? (request) =>
            (
              handler as (
                request: Request,
                context: OwnerPluginContext,
              ) => ReturnType<OwnerPluginFetch>
            ).call(plugin, request, context)
        : null,
    tools,
  };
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

export async function pageHalfProblems(
  scanned: ScannedPlugin | undefined,
  ports: OwnerPluginPorts,
): Promise<string[]> {
  if (!scanned?.files.some((file) => file.path === OWNER_PLUGIN_PAGE_FILE)) return [];
  const root = realpathSync(copyOut(scanned));
  try {
    return await ports.pageProblems(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

async function loadOwnerPlugin(
  scanned: ScannedPlugin,
  ports: OwnerPluginPorts,
): Promise<RunningOwnerPlugin> {
  const base = { id: scanned.id, hash: scanned.hash };
  if (scanned.problem)
    return { ...base, handle: null, tools: [], page: null, error: scanned.problem };
  const has = (name: string) => scanned.files.some((file) => file.path === name);
  if (!has(OWNER_PLUGIN_SERVER_FILE) && !has(OWNER_PLUGIN_PAGE_FILE)) {
    return {
      ...base,
      handle: null,
      tools: [],
      page: null,
      error: `It has neither ${OWNER_PLUGIN_SERVER_FILE} nor ${OWNER_PLUGIN_PAGE_FILE}.`,
    };
  }
  try {
    const root = copyOut(scanned);
    const server = has(OWNER_PLUGIN_SERVER_FILE)
      ? serverHalf(scanned.id, await ports.importModule(path.join(root, OWNER_PLUGIN_SERVER_FILE)))
      : { handle: null, tools: [] };
    const page = has(OWNER_PLUGIN_PAGE_FILE)
      ? await ports.compilePage(path.join(root, OWNER_PLUGIN_PAGE_FILE))
      : null;
    return { ...base, ...server, page, error: null };
  } catch (error) {
    return { ...base, handle: null, tools: [], page: null, error: errorText(error) };
  }
}

export interface SyncInput {
  scanned: readonly ScannedPlugin[];
  approved: Readonly<Record<string, OwnerPluginApproval>>;
  builtIn: readonly string[];
  running: Map<string, RunningOwnerPlugin>;
  ports: OwnerPluginPorts;
}

function approvedVersion(
  plugin: ScannedPlugin,
  approval: OwnerPluginApproval | undefined,
): ScannedPlugin | undefined {
  if (!approval) return undefined;
  if (approval.hash === plugin.hash) return plugin;
  if (!approval.files) return undefined;
  return { id: plugin.id, hash: approval.hash, files: approval.files, problem: null };
}

export async function syncOwnerPlugins(input: SyncInput): Promise<void> {
  const { scanned, approved, builtIn, running, ports } = input;
  const folders = new Set(scanned.map((plugin) => plugin.id));
  for (const id of [...running.keys()]) {
    if (!folders.has(id) || approved[id]?.hash !== running.get(id)!.hash) running.delete(id);
  }
  for (const folder of scanned) {
    const plugin = approvedVersion(folder, approved[folder.id]);
    if (!plugin || running.get(plugin.id)?.hash === plugin.hash) continue;
    running.set(
      plugin.id,
      builtIn.includes(plugin.id)
        ? {
            id: plugin.id,
            hash: plugin.hash,
            handle: null,
            tools: [],
            page: null,
            error: `A built-in plugin is already called "${plugin.id}". Rename the folder.`,
          }
        : await loadOwnerPlugin(plugin, ports),
    );
  }
}
