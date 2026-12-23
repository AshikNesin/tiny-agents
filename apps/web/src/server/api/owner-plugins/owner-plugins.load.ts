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
}

const NOTHING: ServerHalf = { handle: null, tools: [], on: {}, stop() {} };

export interface OwnerPluginPorts {
  importModule(file: string): Promise<unknown>;
  compilePage(file: string): Promise<string>;
  syntaxProblem(file: OwnerPluginFile): Promise<string | null>;
  every(ms: number, run: () => void): () => void;
  pageProblems(root: string): Promise<string[]>;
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

export async function loadOwnerPlugin(
  scanned: ScannedPlugin,
  ports: OwnerPluginPorts,
): Promise<RunningOwnerPlugin> {
  const base = { id: scanned.id, hash: scanned.hash };
  if (scanned.problem) return { ...base, ...NOTHING, page: null, error: scanned.problem };
  const has = (name: string) => scanned.files.some((file) => file.path === name);
  if (!has(OWNER_PLUGIN_SERVER_FILE) && !has(OWNER_PLUGIN_PAGE_FILE)) {
    return {
      ...base,
      ...NOTHING,
      page: null,
      error: `It has neither ${OWNER_PLUGIN_SERVER_FILE} nor ${OWNER_PLUGIN_PAGE_FILE}.`,
    };
  }
  try {
    const root = copyOut(scanned);
    const server = has(OWNER_PLUGIN_SERVER_FILE)
      ? serverHalf(
          scanned.id,
          await ports.importModule(path.join(root, OWNER_PLUGIN_SERVER_FILE)),
          ports,
        )
      : NOTHING;
    try {
      const page = has(OWNER_PLUGIN_PAGE_FILE)
        ? await ports.compilePage(path.join(root, OWNER_PLUGIN_PAGE_FILE))
        : null;
      return { ...base, ...server, page, error: null };
    } catch (error) {
      server.stop();
      throw error;
    }
  } catch (error) {
    return { ...base, ...NOTHING, page: null, error: errorText(error) };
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
    if (!folders.has(id) || approved[id]?.hash !== running.get(id)!.hash) {
      running.get(id)!.stop();
      running.delete(id);
    }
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
            ...NOTHING,
            page: null,
            error: `A built-in plugin is already called "${plugin.id}". Rename the folder.`,
          }
        : await loadOwnerPlugin(plugin, ports),
    );
  }
}
