import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { OwnerPluginFile } from "../../../shared/api/owner-plugins";

const PLUGIN_ID = /^[a-z][a-z0-9-]*$/;
export const MAX_OWNER_PLUGIN_FILES = 200;
export const MAX_OWNER_PLUGIN_BYTES = 1_000_000;
const SKIPPED = /(^|\/)(\.|node_modules(\/|$))/;

export interface ScannedPlugin {
  id: string;
  hash: string;
  files: OwnerPluginFile[];
  problem: string | null;
}

export function isOwnerPluginId(id: string): boolean {
  return PLUGIN_ID.test(id);
}

function hashFiles(files: readonly OwnerPluginFile[]): string {
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${file.path}\0${file.text}\0`);
  return hash.digest("hex");
}

export function readPluginFiles(folder: string): {
  files: OwnerPluginFile[];
  problem: string | null;
} {
  const paths = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"),
    )
    .filter((file) => !SKIPPED.test(file))
    .toSorted();
  if (paths.length > MAX_OWNER_PLUGIN_FILES) {
    return {
      files: [],
      problem: `It has ${paths.length} files; a plugin holds at most ${MAX_OWNER_PLUGIN_FILES}.`,
    };
  }
  const files: OwnerPluginFile[] = [];
  let bytes = 0;
  for (const file of paths) {
    const text = readFileSync(path.join(folder, file), "utf8");
    bytes += Buffer.byteLength(text);
    if (bytes > MAX_OWNER_PLUGIN_BYTES) {
      return { files: [], problem: `It is larger than ${MAX_OWNER_PLUGIN_BYTES} bytes.` };
    }
    files.push({ path: file, text });
  }
  return { files, problem: null };
}

export function scanOwnerPlugins(dir: string): ScannedPlugin[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isOwnerPluginId(entry.name))
    .map((entry) => {
      const { files, problem } = readPluginFiles(path.join(dir, entry.name));
      return { id: entry.name, hash: hashFiles(files), files, problem };
    })
    .toSorted((a, b) => a.id.localeCompare(b.id));
}
