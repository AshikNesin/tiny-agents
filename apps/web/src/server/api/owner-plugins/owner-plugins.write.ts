import { lstatSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { OwnerPluginFile } from "../../../shared/api/owner-plugins";
import { pluginIds } from "../../plugins";
import {
  isOwnerPluginId,
  MAX_OWNER_PLUGIN_BYTES,
  MAX_OWNER_PLUGIN_FILES,
  scanOwnerPlugins,
} from "./owner-plugins.scan";
import { pageHalfProblems } from "./owner-plugins.load";
import type { OwnerPluginHost } from "./owner-plugins.service";

const FILE_PATH = /^[A-Za-z0-9_][A-Za-z0-9._-]*(\/[A-Za-z0-9_][A-Za-z0-9._-]*)*$/;

export interface OwnerPluginChange {
  files: readonly OwnerPluginFile[];
  remove: readonly string[];
}

export type OwnerPluginWrite =
  | { status: "saved"; problems: string[] }
  | { status: "refused"; reason: string };

function isLink(target: string): boolean {
  return lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}

function linkOnTheWay(root: string, file: string): boolean {
  const parts = file.split("/");
  return parts.some((_, index) => isLink(path.join(root, ...parts.slice(0, index + 1))));
}

function refusal(host: OwnerPluginHost, id: string, change: OwnerPluginChange): string | null {
  if (!isOwnerPluginId(id)) {
    return "A plugin's name is lowercase letters, digits and dashes, starting with a letter.";
  }
  if (pluginIds().includes(id)) return `A built-in plugin is already called "${id}".`;
  const paths = [...change.files.map((file) => file.path), ...change.remove];
  if (paths.length === 0) return "Pass a file to write or a path to remove.";
  const bad = paths.find(
    (file) => !FILE_PATH.test(file) || file.split("/").includes("node_modules"),
  );
  if (bad !== undefined) {
    return `"${bad}" is not a path inside the plugin's folder. Use names such as plugin.ts or lib/format.ts.`;
  }
  const root = path.join(host.dir, id);
  if (isLink(root) || paths.some((file) => linkOnTheWay(root, file))) {
    return "The plugin's folder holds a symbolic link, so nothing was written.";
  }
  const kept = new Map(
    (scanOwnerPlugins(host.dir).find((plugin) => plugin.id === id)?.files ?? []).map((file) => [
      file.path,
      file.text,
    ]),
  );
  for (const file of change.remove) kept.delete(file);
  for (const file of change.files) kept.set(file.path, file.text);
  if (kept.size > MAX_OWNER_PLUGIN_FILES) {
    return `A plugin holds at most ${MAX_OWNER_PLUGIN_FILES} files.`;
  }
  const bytes = [...kept.values()].reduce((sum, text) => sum + Buffer.byteLength(text), 0);
  if (bytes > MAX_OWNER_PLUGIN_BYTES) {
    return `A plugin holds at most ${MAX_OWNER_PLUGIN_BYTES} bytes.`;
  }
  return null;
}

export async function writeOwnerPlugin(
  host: OwnerPluginHost,
  id: string,
  change: OwnerPluginChange,
): Promise<OwnerPluginWrite> {
  const reason = refusal(host, id, change);
  if (reason !== null) return { status: "refused", reason };
  const root = path.join(host.dir, id);
  for (const file of change.remove) rmSync(path.join(root, file), { force: true });
  for (const file of change.files) {
    const target = path.join(root, file.path);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, file.text);
  }
  const checked = await Promise.all(change.files.map((file) => host.ports.syntaxProblem(file)));
  const syntax = checked.filter((problem) => problem !== null);
  if (syntax.length > 0) return { status: "saved", problems: syntax };
  const saved = scanOwnerPlugins(host.dir).find((plugin) => plugin.id === id);
  return { status: "saved", problems: await pageHalfProblems(saved, host.ports) };
}
