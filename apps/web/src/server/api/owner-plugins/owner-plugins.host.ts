import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  OWNER_PLUGIN_PAGE_FILE,
  OWNER_PLUGIN_SERVER_FILE,
  PAGE_DOOR_APP,
  type OwnerPluginFile,
} from "../../../shared/api/owner-plugins";
import { hostImports } from "./owner-plugins.compile";
import { readPluginFiles } from "./owner-plugins.scan";

export const BUILT_IN_PLUGINS_AT = "core-plugins";

export function builtInPluginFiles(id: string): OwnerPluginFile[] | null {
  const folder = path.resolve(process.cwd(), "apps/web/src", BUILT_IN_PLUGINS_AT, id);
  if (!existsSync(folder)) return null;
  const { files, problem } = readPluginFiles(folder);
  return problem === null ? files : null;
}

interface PluginHostFile {
  entry: string;
  file: string;
  keysFile: string | null;
  name: string;
  also: Readonly<Record<string, string>>;
  ownCopy: readonly string[];
  withheld: readonly string[];
}

export const PLUGIN_HOSTS: readonly PluginHostFile[] = [
  {
    entry: OWNER_PLUGIN_PAGE_FILE,
    file: "client/plugin-host.gen.ts",
    keysFile: "shared/plugin-host-keys.gen.ts",
    name: "PAGE_HOST",
    also: { [PAGE_DOOR_APP]: "~/client/lib/plugin-app" },
    ownCopy: ["lucide-react", "zod"],
    withheld: [],
  },
  {
    entry: OWNER_PLUGIN_SERVER_FILE,
    file: "server/plugin-host.gen.ts",
    keysFile: null,
    name: "SERVER_HOST",
    also: {},
    ownCopy: [],
    withheld: ["@tiny-agents/sandbox-sdk/"],
  },
];

export async function builtInHostImports(src: string, host: PluginHostFile): Promise<string[]> {
  const { entry } = host;
  const keys = new Set<string>(Object.keys(host.also));
  const folder = path.join(src, BUILT_IN_PLUGINS_AT);
  for (const id of readdirSync(folder).toSorted()) {
    const root = path.join(folder, id);
    if (!existsSync(path.join(root, entry))) continue;
    const used = await hostImports(path.join(root, entry), {
      root,
      standsAt: `${BUILT_IN_PLUGINS_AT}/${id}`,
    });
    for (const key of used) {
      if (!host.withheld.some((prefix) => key.startsWith(prefix))) keys.add(key);
    }
  }
  return [...keys].toSorted();
}

function importPath(host: PluginHostFile, named: string): string {
  const key = host.also[named] ?? named;
  if (host.ownCopy.includes(key)) return `${key}?plugins`;
  if (!key.startsWith("~/")) return key;
  const from = path.posix.dirname(host.file);
  const to = path.posix.relative(from, key.slice(2));
  return to.startsWith(".") ? to : `./${to}`;
}

export function pluginHostSource(host: PluginHostFile, keys: readonly string[]): string {
  const lines = keys.map(
    (key) => `  ${JSON.stringify(key)}: () => import(${JSON.stringify(importPath(host, key))}),`,
  );
  if (host.keysFile === null) {
    return [
      `export const ${host.name}: Readonly<Record<string, () => Promise<unknown>>> = {`,
      ...lines,
      "};",
      "",
    ].join("\n");
  }
  const from = path.posix
    .relative(path.posix.dirname(host.file), host.keysFile)
    .replace(/\.ts$/, "");
  return [
    `import type { ${host.name}_KEYS } from ${JSON.stringify(from)};`,
    "",
    `export const ${host.name}: Readonly<`,
    `  Record<(typeof ${host.name}_KEYS)[number], () => Promise<unknown>>`,
    "> = {",
    ...lines,
    "};",
    "",
  ].join("\n");
}

export function pluginHostKeysSource(host: PluginHostFile, keys: readonly string[]): string {
  return [
    `export const ${host.name}_KEYS = [`,
    ...keys.map((key) => `  ${JSON.stringify(key)},`),
    "] as const;",
    "",
  ].join("\n");
}
