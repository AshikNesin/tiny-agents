import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { pipeline } from "node:stream/promises";
import type { TranscribeModel } from "transcribe-cpp";
import { agentDbPath } from "../../../server/env";
import { app } from "../../../server/app-root";

export const DICTATION_SAMPLE_RATE = 16_000;

export interface ModelFile {
  readonly url: string;
  readonly file: string;
  readonly size: number;
  readonly sha256: string;
}

export const RECOGNIZER_FILE: ModelFile = {
  url: "https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf/resolve/main/parakeet-unified-en-0.6b-Q8_0.gguf",
  file: "parakeet-unified-en-0.6b-Q8_0.gguf",
  size: 731_357_568,
  sha256: "4b50b6dd862bf6e346929aaf4f5eaacec003bfa3f56462d6c874b41ef2f38795",
};

interface DictationText {
  committed: string;
  tentative: string;
}

export interface DictationStream {
  feed(pcm: Float32Array): Promise<DictationText>;
  finish(): Promise<string>;
  close(): void;
}

export interface DictationEngine {
  open(onDownload: (percent: number) => void): Promise<DictationStream>;
}

export interface DictationModelLoad {
  model: Promise<TranscribeModel>;
  progress: { percent: number; watchers: Set<(percent: number) => void> };
}

export function dictationEngine(): DictationEngine {
  return (app().dictationEngine ??= { open: openParakeetStream });
}

export function modelPath({ file }: ModelFile): string {
  return join(dirname(agentDbPath()), "speech", file);
}

export async function hasModelFile(model: ModelFile): Promise<boolean> {
  return (await stat(modelPath(model)).catch(missingFile))?.size === model.size;
}

export function loadRecognizer(): Promise<TranscribeModel> {
  return watchModel(() => {});
}

async function openParakeetStream(onDownload: (percent: number) => void): Promise<DictationStream> {
  const model = await watchModel(onDownload);
  const session = model.createSession();
  const stream = await session.stream({ commitPolicy: "stable_prefix" });
  const text = () => ({ committed: stream.text.committed, tentative: stream.text.tentative });
  return {
    feed: async (pcm) => {
      await stream.feed(pcm);
      return text();
    },
    finish: async () => {
      await stream.finalize();
      return stream.text.full.trim();
    },
    close: () => {
      stream.reset();
      session.dispose();
    },
  };
}

function watchModel(onDownload: (percent: number) => void): Promise<TranscribeModel> {
  const { model, progress } = (app().dictationModel ??= startModelLoad());
  onDownload(progress.percent);
  progress.watchers.add(onDownload);
  return model.finally(() => progress.watchers.delete(onDownload));
}

function startModelLoad(): DictationModelLoad {
  const progress = { percent: 0, watchers: new Set<(percent: number) => void>() };
  const report = (percent: number) => {
    if (percent === progress.percent) return;
    progress.percent = percent;
    for (const watcher of progress.watchers) watcher(percent);
  };
  const model = ensureModelFile(RECOGNIZER_FILE, report)
    .then(async (path) =>
      (await import("transcribe-cpp")).TranscribeModel.load(path, { backend: "cpu" }),
    )
    .catch((error: unknown) => {
      app().dictationModel = undefined;
      throw error;
    });
  return { model, progress };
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

export async function ensureModelFile(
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
