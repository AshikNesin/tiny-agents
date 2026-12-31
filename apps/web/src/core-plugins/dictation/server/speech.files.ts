import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { pipeline } from "node:stream/promises";
import { agentDbPath } from "../../../server/env";
import { app } from "../../../server/app-root";

export interface ModelFile {
  readonly url: string;
  readonly file: string;
  readonly size: number;
  readonly sha256: string;
}

export function modelPath({ file }: ModelFile): string {
  return join(dirname(agentDbPath()), "speech", file);
}

export async function hasModelFile(model: ModelFile): Promise<boolean> {
  return (await stat(modelPath(model)).catch(missingFile))?.size === model.size;
}

interface ModelDownload {
  readonly path: Promise<string>;
  readonly watchers: Set<(percent: number) => void>;
}

const DOWNLOADS_KEY = "dictation.downloads";

function modelDownloads(): Map<string, ModelDownload> {
  const { pluginState } = app();
  const existing = pluginState.get(DOWNLOADS_KEY) as Map<string, ModelDownload> | undefined;
  if (existing) return existing;
  const created = new Map<string, ModelDownload>();
  pluginState.set(DOWNLOADS_KEY, created);
  return created;
}

async function ensureModelFile(
  model: ModelFile,
  report: (percent: number) => void,
): Promise<string> {
  const downloads = modelDownloads();
  let download = downloads.get(model.file);
  if (!download) {
    const watchers = new Set<(percent: number) => void>();
    const path = fetchModelFile(model, (percent) => {
      for (const watcher of watchers) watcher(percent);
    }).finally(() => downloads.delete(model.file));
    download = { path, watchers };
    downloads.set(model.file, download);
  }
  const { path, watchers } = download;
  watchers.add(report);
  return path.finally(() => watchers.delete(report));
}

export async function ensureModelFiles(
  models: readonly ModelFile[],
  report: (percent: number) => void,
): Promise<void> {
  const present = await Promise.all(models.map(hasModelFile));
  const missing = models.filter((_, index) => !present[index]);
  const total = missing.reduce((sum, { size }) => sum + size, 0);
  let done = 0;
  for (const model of missing) {
    await ensureModelFile(model, (percent) =>
      report(Math.floor(((done + (model.size * percent) / 100) / total) * 100)),
    );
    done += model.size;
  }
}

async function fetchModelFile(
  model: ModelFile,
  report: (percent: number) => void,
): Promise<string> {
  const path = modelPath(model);
  if (await hasModelFile(model)) {
    report(100);
    return path;
  }
  await mkdir(dirname(path), { recursive: true });
  const partial = `${path}.partial`;
  const response = await fetch(model.url);
  if (!response.ok || !response.body) {
    throw new Error(`Could not download the speech model: HTTP ${response.status}`);
  }
  const hash = createHash("sha256");
  let received = 0;
  const body = Readable.fromWeb(response.body as WebReadableStream<Uint8Array>);
  body.on("data", (chunk: Buffer) => {
    hash.update(chunk);
    received += chunk.length;
    report(Math.min(99, Math.floor((received / model.size) * 100)));
  });
  await pipeline(body, createWriteStream(partial));
  if (hash.digest("hex") !== model.sha256) {
    await rm(partial, { force: true });
    throw new Error("The downloaded speech model did not match its checksum");
  }
  await rename(partial, path);
  report(100);
  return path;
}

function missingFile(error: unknown): undefined {
  if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
  throw error;
}
