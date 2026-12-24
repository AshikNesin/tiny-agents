import type { McpServer } from "@modelcontextprotocol/server";
import type { Hono } from "hono";
import type { McpCaller } from "./mcp/mcp.routes";
import { openRoutes } from "./open-routes";
import type { AppEnv } from "./types";

export type Access = "public" | "session" | "admin";

interface FeatureJob {
  readonly name: string;
  readonly handler: (job: never) => unknown;
}

export interface ToolSet {
  readonly name: string;
  readonly register: (server: McpServer, caller: McpCaller) => void;
}

type OpenRoutes = readonly `${string} /${string}`[];

type FeatureSpec<J extends FeatureJob> = {
  name: string;
  jobs?: readonly J[];
  tools?: ToolSet;
  openCorsPaths?: readonly string[];
} & (
  | {
      access: "session" | "admin";
      base: `/${string}`;
      path?: never;
      open?: never;
      routes: Hono<AppEnv>;
    }
  | { access: "public"; base: `/${string}`; path?: never; open: OpenRoutes; routes: Hono<AppEnv> }
  | {
      access: "public";
      base?: never;
      path: `/${string}`;
      open: OpenRoutes;
      routes: Hono<AppEnv>;
    }
  | { access: Access; base?: never; path?: never; open?: never; routes?: never }
);

export interface Feature<J extends FeatureJob = FeatureJob> {
  readonly name: string;
  readonly access: Access;
  readonly mount?: { readonly path: string; readonly routes: Hono<AppEnv> };
  readonly open: readonly string[];
  readonly jobs: readonly J[];
  readonly tools?: ToolSet;
  readonly openCorsPaths: readonly string[];
}

const pending = new Set<Feature | ToolSet>();
const listed = new Set<Feature>();

export function defineFeature<J extends FeatureJob = never>(spec: FeatureSpec<J>): Feature<J> {
  const {
    name,
    access,
    base,
    path,
    routes,
    open = [],
    jobs = [],
    tools,
    openCorsPaths = [],
  } = spec;
  const at = path ?? base;
  if (routes && !at?.startsWith("/")) {
    throw new Error(`The ${name} feature is mounted at "${at}". Start its path with "/".`);
  }
  const feature: Feature<J> = {
    name,
    access,
    mount: routes && { path: path ?? `/api/v1${base}`, routes },
    open,
    jobs,
    tools,
    openCorsPaths,
  };
  pending.add(feature);
  return feature;
}

export function defineTools(name: string, register: ToolSet["register"]): ToolSet {
  const tools: ToolSet = { name, register };
  pending.add(tools);
  return tools;
}

export function takeTools(features: readonly Feature[]): void {
  for (const { tools } of features) if (tools) pending.delete(tools);
}

function check(features: readonly Feature[]): void {
  const names = new Set<string>();
  const mounts = new Map<string, string>();
  for (const { name, access, mount, open } of features) {
    if (names.has(name)) throw new Error(`Two features of the app are named ${name}. Rename one.`);
    names.add(name);
    if (!mount) continue;

    const at = mount.path.replace(/\/+$/, "") || "/";
    if (mounts.has(at)) {
      throw new Error(
        `The ${mounts.get(at)} and ${name} features are both mounted at ${at}. Give each a path of its own.`,
      );
    }
    mounts.set(at, name);

    if (access !== "public") continue;
    const unguarded = openRoutes(mount.routes);
    const undeclared = unguarded.filter((route) => !open.includes(route));
    if (undeclared.length > 0) {
      throw new Error(
        `The ${name} feature is public, and these routes have no guard: ${undeclared.join(", ")}. Put requireSession before each one, or name it in the feature's \`open\` when anyone may call it.`,
      );
    }
    const stale = open.filter((route) => !unguarded.includes(route));
    if (stale.length > 0) {
      throw new Error(
        `The ${name} feature names routes in \`open\` that it does not leave open: ${stale.join(", ")}. Write each as its router has it, or remove it.`,
      );
    }
  }
}

export function takeFeatures(features: readonly Feature[]): void {
  for (const feature of features) {
    pending.delete(feature);
    listed.add(feature);
  }
  check(features);
  const left = [...pending];
  const missing = left.filter((part) => "access" in part).map((part) => part.name);
  if (missing.length > 0) {
    throw new Error(
      `Features are defined but not in the app: ${missing.join(", ")}. Add them to the \`features\` it passes to createApp().`,
    );
  }
  if (left.length > 0) {
    throw new Error(
      `MCP tools are defined but not served: ${left.map((part) => part.name).join(", ")}. Set them as the \`tools\` of a feature that the app passes to mcpFeature().`,
    );
  }
}

export function listedFeatures(): readonly Feature[] {
  return [...listed];
}
