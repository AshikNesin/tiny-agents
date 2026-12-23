import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const FOLDER = "tiny-agents-chrome";

function extensionFolder(): string {
  const candidates = [
    fileURLToPath(new URL("./chrome-extension", import.meta.url)),
    path.resolve(process.cwd(), "packages/chrome-extension/extension"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`The Chrome extension's files are missing: ${candidates.join(", ")}`);
  return found;
}

export async function extensionZip(): Promise<Uint8Array<ArrayBuffer>> {
  const root = extensionFolder();
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files: Record<string, Uint8Array> = {};
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(root, file).split(path.sep).join("/");
    files[`${FOLDER}/${name}`] = await readFile(file);
  }
  return new Uint8Array(zipSync(files));
}
