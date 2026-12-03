import type { IncomingMessage, Server } from "node:http";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { logger } from "@groot/core/logger";
import type { DictationServerEvent } from "../../../shared/api/dictation";
import { createTicketStore, isOriginAllowed, onUpgrade, rejectUpgrade } from "../ws/upgrade";
import { featureOn } from "../options/features";
import { DICTATION_SAMPLE_RATE, dictationEngine, type DictationStream } from "./dictation.engine";

const PATH = /^\/api\/v1\/dictation\/ws$/;
const MAX_SECONDS = 10 * 60;

const tickets = createTicketStore<{ userId: number }>({
  perUserLimit: 10,
  limitMessage: "Too many voice input requests. Wait a moment.",
});

export function issueDictationTicket(userId: number): string {
  return tickets.issue({ userId });
}

export function resetDictationTicketsForTests(): void {
  tickets.reset();
}

export function attachDictationWs(
  httpServer: Server,
  originAllowed: (req: IncomingMessage) => boolean = isOriginAllowed,
): { close(): void } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  onUpgrade(httpServer, PATH, originAllowed, ({ req, socket, head, url }) => {
    if (!featureOn("voice")) return rejectUpgrade(socket, "409 Conflict");
    if (!tickets.redeem(url.searchParams.get("ticket") ?? "", () => true)) {
      return rejectUpgrade(socket, "401 Unauthorized");
    }
    wss.handleUpgrade(req, socket, head, (ws) => void dictate(ws));
  });
  return {
    close() {
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}

function pcmFrom(data: RawData): Float32Array {
  const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
  const pcm = new Float32Array(bytes.length >> 1);
  for (let i = 0; i < pcm.length; i++) pcm[i] = bytes.readInt16LE(i * 2) / 32768;
  return pcm;
}

function reasonText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function dictate(ws: WebSocket): Promise<void> {
  const send = (event: DictationServerEvent) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
  };
  const fail = (error: unknown) => {
    logger.warn({ err: error }, "Voice input failed");
    send({ type: "error", message: reasonText(error) });
    ws.close(1011, "Voice input failed");
  };
  let closed = false;
  let samples = 0;
  let queue = Promise.resolve();
  let stream: DictationStream | undefined;
  let finishing = false;

  const finish = () => {
    if (finishing || !stream) return;
    finishing = true;
    const open = stream;
    queue = queue
      .then(() => open.finish())
      .then((text) => {
        send({ type: "done", text });
        ws.close(1000, "Done");
      })
      .catch(fail);
  };
  const feed = (data: RawData) => {
    const open = stream;
    if (!open || finishing) return;
    const pcm = pcmFrom(data);
    samples += pcm.length;
    if (samples > MAX_SECONDS * DICTATION_SAMPLE_RATE) return finish();
    queue = queue
      .then(() => open.feed(pcm))
      .then((text) => send({ type: "text", ...text }))
      .catch(fail);
  };

  ws.on("message", (data, isBinary) => (isBinary ? feed(data) : finish()));
  ws.once("close", () => {
    closed = true;
    const open = stream;
    if (open) queue = queue.then(() => open.close());
  });
  ws.on("error", (error) => logger.warn({ err: error }, "Voice input socket error"));

  try {
    stream = await dictationEngine().open((percent) =>
      send({
        type: "loading",
        message: percent < 100 ? "Downloading the speech model" : "Loading the speech model",
        progress: percent,
      }),
    );
  } catch (error) {
    return fail(error);
  }
  if (closed) return stream.close();
  send({ type: "ready", sampleRate: DICTATION_SAMPLE_RATE });
}
