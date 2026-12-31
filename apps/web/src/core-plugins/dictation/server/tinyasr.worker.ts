import { readFileSync } from "node:fs";
import { parentPort, workerData, type MessagePort } from "node:worker_threads";
import { gunzipSync } from "node:zlib";
import type {
  SpeechMessage,
  SpeechReplies,
  SpeechReply,
  SpeechRequest,
  SpeechWorkerData,
} from "./tinyasr.protocol";
import { errorText } from "@tiny-agents/std";
import { TinyAsr } from "./tinyasr.wasm";

function serve(port: MessagePort, files: SpeechWorkerData): void {
  const asr = new TinyAsr(readFileSync(files.wasm));
  const vad = gunzipSync(readFileSync(files.vad));
  const models = new Map<string, number>();

  const modelsFor = (pack: string): number => {
    let handle = models.get(pack);
    if (handle === undefined) {
      handle = asr.load(gunzipSync(readFileSync(pack)), vad);
      models.set(pack, handle);
    }
    return handle;
  };

  const run = (request: SpeechRequest): SpeechReplies[SpeechRequest["op"]] => {
    switch (request.op) {
      case "open":
        return asr.openSession(modelsFor(request.pack), request.language);
      case "push":
        return asr.push(request.session, request.pcm);
      case "finish":
        return asr.finish(request.session);
      case "free":
        asr.freeSession(request.session);
        return null;
      case "transcribe":
        return asr.transcribe(modelsFor(request.pack), request.language, request.pcm);
    }
  };

  port.on("message", (message: SpeechMessage) => {
    let reply: SpeechReply;
    try {
      reply = { id: message.id, ok: true, value: run(message) };
    } catch (error) {
      reply = { id: message.id, ok: false, error: errorText(error) };
    }
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    port.postMessage(reply);
  });
}

if (parentPort) serve(parentPort, workerData as SpeechWorkerData);
