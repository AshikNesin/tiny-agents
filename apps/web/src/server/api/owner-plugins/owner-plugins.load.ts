import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { PluginTool } from "@tiny-agents/agent";
import { logger } from "@groot/core/logger";
import { errorText } from "@tiny-agents/std";
import {
  OWNER_PLUGIN_PAGE_FILE,
  OWNER_PLUGIN_SERVER_FILE,
  type OwnerPluginFile,
} from "../../../shared/api/owner-plugins";
import { ownerPluginStore, type OwnerPluginStore } from "./owner-plugins.data";
import { SERVER_HOST } from "../../plugin-host.gen";
import {
  compileBuiltInServer,
  compileOwnerPluginPage,
  SERVER_HOST_GLOBAL,
  type CompiledServerHalf,
  ownerPluginPageProblems,
  ownerPluginSyntaxProblem,
  type PluginHome,
} from "./owner-plugins.compile";
import { BUILT_IN_PLUGINS_AT, builtInPluginFiles } from "./owner-plugins.host";
import type { OwnerPluginApproval } from "./owner-plugins.store";
import type { ScannedPlugin } from "./owner-plugins.scan";

type OwnerPluginFetch = (request: Request) => Response | Promise<Response>;

interface OwnerPluginContext {
  store: OwnerPluginStore;
}

const OWNER_PLUGIN_EVENTS = ["message.received", "turn.ended", "tool.finished"] as const;
export type OwnerPluginEvent = (typeof OWNER_PLUGIN_EVENTS)[number];

type OwnerPluginListener = (payload: unknown) => unknown;

interface ServerHalf {
  handle: OwnerPluginFetch | null;
  tools: PluginTool[];
  on: Partial<Record<OwnerPluginEvent, OwnerPluginListener>>;
  stop(): void;
}

export interface RunningOwnerPlugin extends ServerHalf {
  id: string;
  hash: string;
  page: string | null;
  error: string | null;
  replaces: unknown;
}

const NOTHING: ServerHalf = { handle: null, tools: [], on: {}, stop() {} };
const NOT_BUILT_IN = { replaces: null };

export interface OwnerPluginPorts {
  importModule(file: string): Promise<unknown>;
  compilePage(home: PluginHome): Promise<string>;
  syntaxProblem(file: OwnerPluginFile): Promise<string | null>;
  every(ms: number, run: () => void): () => void;
  pageProblems(home: PluginHome): Promise<string[]>;
  builtInFiles(id: string): OwnerPluginFile[] | null;
  compileServer(home: PluginHome): Promise<CompiledServerHalf>;
}

export const NODE_PORTS: OwnerPluginPorts = {
  importModule: (file) => import(pathToFileURL(file).href),
  compilePage: compileOwnerPluginPage,
  syntaxProblem: ownerPluginSyntaxProblem,
  every(ms, run) {
    const timer = setInterval(run, ms);
    timer.unref();
    return () => clearInterval(timer);
  },
  pageProblems: ownerPluginPageProblems,
  builtInFiles: builtInPluginFiles,
  compileServer: (home) => compileBuiltInServer(home, new Set(Object.keys(SERVER_HOST))),
};

const serverHost: Readonly<Record<string, (() => Promise<unknown>) | undefined>> = SERVER_HOST;

async function serverHostModules(keys: readonly string[]): Promise<Record<string, unknown>> {
  const loaded = await Promise.all(
    keys.map(async (key) => {
      const load = serverHost[key];
      if (!load) throw new Error(`The app does not offer "${key}" to plugins.`);
      const offered = Object.defineProperty({ ...((await load()) as object) }, "__esModule", {
        value: true,
      });
      return [key, offered] as const;
    }),
  );
  return Object.fromEntries(loaded);
}

const COMPILED_SERVER_FILE = ".server.mjs";

async function builtInServerHalf(
  scanned: ScannedPlugin,
  home: PluginHome,
  ports: OwnerPluginPorts,
): Promise<unknown> {
  const built = await ports.compileServer(home);
  if (!scanned.files.some((file) => built.inputs.includes(file.path))) return null;
  const file = path.join(home.root, COMPILED_SERVER_FILE);
  writeFileSync(file, built.text);
  Object.assign(globalThis, { [SERVER_HOST_GLOBAL]: serverHostModules });
  const exported = Object.values((await ports.importModule(file)) as Record<string, unknown>);
  const plugin = exported.find((value) => (value as { id?: unknown } | null)?.id === scanned.id);
  if (!plugin) {
    throw new Error(
      `${scanned.id}/${OWNER_PLUGIN_SERVER_FILE} must still export the plugin "${scanned.id}".`,
    );
  }
  return plugin;
}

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

function listenersOf(id: string, given: unknown, context: OwnerPluginContext): ServerHalf["on"] {
  if (given === undefined) return {};
  const entries = Object.entries(
    (typeof given === "object" && given !== null ? given : {}) as object,
  );
  const known: readonly string[] = OWNER_PLUGIN_EVENTS;
  const on: ServerHalf["on"] = {};
  for (const [event, listener] of entries) {
    if (!known.includes(event) || typeof listener !== "function") {
      throw new Error(
        `${id}/${OWNER_PLUGIN_SERVER_FILE}: on takes functions named ${OWNER_PLUGIN_EVENTS.join(", ")}; "${event}" is not one.`,
      );
    }
    on[event as OwnerPluginEvent] = (payload) =>
      (listener as (payload: unknown, context: OwnerPluginContext) => unknown).call(
        given,
        payload,
        context,
      );
  }
  return on;
}

const MINUTE_MS = 60_000;

function timerOf(
  id: string,
  given: unknown,
  context: OwnerPluginContext,
  ports: OwnerPluginPorts,
): () => void {
  if (given === undefined) return NOTHING.stop;
  const { minutes, run } = (given ?? {}) as { minutes?: unknown; run?: unknown };
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 1) {
    throw new Error(`${id}/${OWNER_PLUGIN_SERVER_FILE}: every needs minutes of 1 or more.`);
  }
  if (typeof run !== "function") {
    throw new Error(`${id}/${OWNER_PLUGIN_SERVER_FILE}: every needs a run() function.`);
  }
  const state = { busy: false };
  return ports.every(minutes * MINUTE_MS, () => {
    if (state.busy) return;
    state.busy = true;
    void Promise.resolve()
      .then(() => (run as (context: OwnerPluginContext) => unknown).call(given, context))
      .catch((error: unknown) =>
        logger.warn({ error, plugin: id }, "An owner plugin's timer failed"),
      )
      .finally(() => {
        state.busy = false;
      });
  });
}

function serverHalf(id: string, loaded: unknown, ports: OwnerPluginPorts): ServerHalf {
  const plugin = (loaded as { default?: unknown } | null)?.default;
  const parts = (typeof plugin === "object" && plugin !== null ? plugin : {}) as {
    fetch?: unknown;
    tools?: unknown;
    on?: unknown;
    every?: unknown;
  };
  const context: OwnerPluginContext = { store: ownerPluginStore(id) };
  const tools = toolsOf(id, parts.tools, context);
  const on = listenersOf(id, parts.on, context);
  const does =
    typeof parts.fetch === "function" ||
    tools.length > 0 ||
    Object.keys(on).length > 0 ||
    parts.every !== undefined;
  if (!does) {
    throw new Error(
      `${id}/${OWNER_PLUGIN_SERVER_FILE} must default-export an object with at least one of: a fetch(request) function, a tools list, on listeners, an every timer.`,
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
    on,
    stop: timerOf(id, parts.every, context, ports),
  };
}

interface PluginSource {
  files: readonly OwnerPluginFile[];
  standsAt: string | null;
}

export function laidOver(
  shipped: readonly OwnerPluginFile[],
  changed: readonly OwnerPluginFile[],
): OwnerPluginFile[] {
  const mine = new Map(changed.map((file) => [file.path, file]));
  return [
    ...shipped.map((file) => mine.get(file.path) ?? file),
    ...changed.filter((file) => !shipped.some((other) => other.path === file.path)),
  ];
}

function pluginSource(
  scanned: ScannedPlugin,
  builtIn: boolean,
  ports: OwnerPluginPorts,
): PluginSource | null {
  if (!builtIn) return { files: scanned.files, standsAt: null };
  const shipped = ports.builtInFiles(scanned.id);
  if (!shipped) return null;
  return {
    files: laidOver(shipped, scanned.files),
    standsAt: `${BUILT_IN_PLUGINS_AT}/${scanned.id}`,
  };
}

function copyOut(id: string, source: PluginSource): PluginHome {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), `tiny-agents-plugin-${id}-`)));
  for (const file of source.files) {
    const target = path.join(root, file.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.text);
  }
  return { root, standsAt: source.standsAt };
}

const hasFile = (source: PluginSource, name: string) =>
  source.files.some((file) => file.path === name);

export async function pageHalfProblems(
  scanned: ScannedPlugin | undefined,
  builtIn: boolean,
  ports: OwnerPluginPorts,
): Promise<string[]> {
  const source = scanned && pluginSource(scanned, builtIn, ports);
  if (!source || !hasFile(source, OWNER_PLUGIN_PAGE_FILE)) return [];
  const home = copyOut(scanned.id, source);
  try {
    return await ports.pageProblems(home);
  } finally {
    rmSync(home.root, { recursive: true, force: true });
  }
}

export async function loadOwnerPlugin(
  scanned: ScannedPlugin,
  builtIn: boolean,
  ports: OwnerPluginPorts,
): Promise<RunningOwnerPlugin> {
  const base = { id: scanned.id, hash: scanned.hash };
  const failed = (error: string) => ({ ...base, ...NOTHING, ...NOT_BUILT_IN, page: null, error });
  if (scanned.problem) return failed(scanned.problem);
  const source = pluginSource(scanned, builtIn, ports);
  if (!source) {
    return failed(
      `The source of the built-in plugin "${scanned.id}" is not on this server, so it cannot be changed here.`,
    );
  }
  const has = (name: string) => hasFile(source, name);
  if (!has(OWNER_PLUGIN_SERVER_FILE) && !has(OWNER_PLUGIN_PAGE_FILE)) {
    return failed(`It has neither ${OWNER_PLUGIN_SERVER_FILE} nor ${OWNER_PLUGIN_PAGE_FILE}.`);
  }
  try {
    const home = copyOut(scanned.id, source);
    const server =
      !builtIn && has(OWNER_PLUGIN_SERVER_FILE)
        ? serverHalf(
            scanned.id,
            await ports.importModule(path.join(home.root, OWNER_PLUGIN_SERVER_FILE)),
            ports,
          )
        : NOTHING;
    try {
      const replaces =
        builtIn && has(OWNER_PLUGIN_SERVER_FILE)
          ? await builtInServerHalf(scanned, home, ports)
          : null;
      const page = has(OWNER_PLUGIN_PAGE_FILE) ? await ports.compilePage(home) : null;
      return { ...base, ...server, page, error: null, replaces };
    } catch (error) {
      server.stop();
      throw error;
    }
  } catch (error) {
    return failed(errorText(error));
  }
}

export interface SyncInput {
  scanned: readonly ScannedPlugin[];
  approved: Readonly<Record<string, OwnerPluginApproval>>;
  builtIn: readonly string[];
  running: Map<string, RunningOwnerPlugin>;
  ports: OwnerPluginPorts;
  folderExists(id: string): boolean;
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
    if (!folders.has(id) || approved[id]?.hash !== running.get(id)!.hash) {
      running.get(id)!.stop();
      running.delete(id);
    }
  }
  for (const folder of scanned) {
    const plugin = approvedVersion(folder, approved[folder.id]);
    if (!plugin || running.get(plugin.id)?.hash === plugin.hash) continue;
    const loaded = await loadOwnerPlugin(plugin, builtIn.includes(plugin.id), ports);
    if (input.folderExists(plugin.id)) running.set(plugin.id, loaded);
    else loaded.stop();
  }
}
