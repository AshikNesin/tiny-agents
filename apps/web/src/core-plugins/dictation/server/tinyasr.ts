import { rm } from "node:fs/promises";
import { Worker } from "node:worker_threads";
import { logger } from "@groot/core/logger";
import { app } from "../../../server/app-root";
import { ensureModelFiles, modelPath } from "./speech.files";
import { TINYASR_VAD, TINYASR_WASM, type SpeechLanguage } from "./tinyasr.catalog";
import type {
  SpeechMessage,
  SpeechReplies,
  SpeechReply,
  SpeechRequest,
  SpeechWorkerData,
} from "./tinyasr.protocol";
import { LiveTranscript, wordsText } from "./tinyasr.text";

export interface LiveRecognition {
  feed(pcm: Float32Array): Promise<{ committed: string; tentative: string }>;
  finish(): Promise<string>;
  close(): void;
}

export interface Recognizer {
  listen(): Promise<LiveRecognition>;
  read(pcm: Float32Array): Promise<string>;
}

const RETIRED_MODEL = "parakeet-unified-en-0.6b-Q8_0.gguf";

export interface SpeechWorker {
  request<Op extends SpeechRequest["op"]>(
    request: Extract<SpeechRequest, { op: Op }>,
  ): Promise<SpeechReplies[Op]>;
}

function workerSource(): { source: URL | string; eval: boolean } {
  const here = import.meta.url;
  if (!here.endsWith(".ts")) return { source: new URL("./speech-worker.js", here), eval: false };
  const entry = new URL("./tinyasr.worker.ts", here).href;
  const tsx = import.meta.resolve("tsx/esm/api");
  return {
    source: `import(${JSON.stringify(tsx)}).then((api) => { api.register(); return import(${JSON.stringify(entry)}); });`,
    eval: true,
  };
}

function startWorker(): SpeechWorker {
  const { source, eval: evaluate } = workerSource();
  const data: SpeechWorkerData = { wasm: modelPath(TINYASR_WASM), vad: modelPath(TINYASR_VAD) };
  const worker = new Worker(source, { eval: evaluate, workerData: data });
  worker.unref();
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  let next = 0;
  let stopped: Error | undefined;
  const stop = (error: Error) => {
    stopped ??= error;
    if (app().speechWorker === speech) app().speechWorker = undefined;
    for (const waiting of pending.values()) waiting.reject(error);
    pending.clear();
  };
  worker.on("message", (reply: SpeechReply) => {
    const waiting = pending.get(reply.id);
    pending.delete(reply.id);
    if (reply.ok) waiting?.resolve(reply.value);
    else waiting?.reject(new Error(reply.error));
  });
  worker.on("error", (error: Error) => {
    logger.warn({ err: error }, "Voice input: the speech worker failed");
    stop(error);
  });
  worker.on("exit", (code) => stop(new Error(`The speech worker stopped (exit code ${code})`)));
  const speech: SpeechWorker = {
    request(request) {
      const id = ++next;
      return new Promise((resolve, reject) => {
        if (stopped) return reject(stopped);
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
        // oxlint-disable-next-line unicorn/require-post-message-target-origin
        worker.postMessage({ ...request, id } satisfies SpeechMessage);
      });
    },
  };
  return speech;
}

function goneWithTheWorker(): void {}

function speechWorker(): SpeechWorker {
  return (app().speechWorker ??= startWorker());
}

async function forgetRetiredModel(): Promise<void> {
  const path = modelPath({ url: "", file: RETIRED_MODEL, size: 0, sha256: "" });
  await rm(path, { force: true }).catch((error: unknown) =>
    logger.warn({ err: error, path }, "Voice input: could not remove the old speech model"),
  );
}

export async function openRecognizer(
  { code, pack, files }: SpeechLanguage,
  onDownload: (percent: number) => void,
): Promise<Recognizer> {
  await ensureModelFiles(files, onDownload);
  void forgetRetiredModel();
  const language = { pack: modelPath(pack), language: code };
  return {
    async listen() {
      const worker = speechWorker();
      const session = await worker.request({ op: "open", ...language });
      const transcript = new LiveTranscript();
      let open = true;
      return {
        feed: async (pcm) => transcript.apply(await worker.request({ op: "push", session, pcm })),
        finish: async () => {
          open = false;
          transcript.apply(await worker.request({ op: "finish", session }));
          return transcript.text;
        },
        close: () => {
          if (!open) return;
          open = false;
          void worker.request({ op: "free", session }).catch(goneWithTheWorker);
        },
      };
    },
    async read(pcm) {
      return wordsText(await speechWorker().request({ op: "transcribe", ...language, pcm })).trim();
    },
  };
}
