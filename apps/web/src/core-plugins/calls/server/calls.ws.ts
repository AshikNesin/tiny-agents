import type { IncomingMessage, Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { logger } from "@groot/core/logger";
import {
  createTicketStore,
  isOriginAllowed,
  onUpgrade,
  rejectUpgrade,
} from "../../../server/api/ws/upgrade";
import { CALLS_WS_PATH, type VoiceCallProvider } from "../contract";
import { callsEnabled } from "./calls.settings";
import type { LineMedia, LineSignal } from "./voice-line";

const PATH = new RegExp(`^${CALLS_WS_PATH.replace(/\//g, "\\/")}$`);
const MAX_PAYLOAD_BYTES = 512 * 1024;
const MAX_BUFFERED_BYTES = 2 * 1024 * 1024;

const tickets = createTicketStore<{ userId: number; callId: string }>({
  perUserLimit: 10,
  limitMessage: "Too many voice call connections. Wait a moment.",
});

export interface CallMediaTicket {
  userId: number;
  callId: string;
}

export function issueCallMediaTicket(input: CallMediaTicket): string {
  return tickets.issue({ userId: input.userId, callId: input.callId });
}

export function resetCallMediaTicketsForTests(): void {
  tickets.reset();
}

export type CallMediaLookup = (
  userId: number,
  callId: string,
) => { provider: VoiceCallProvider; media: LineMedia } | null;

export function attachCallsWs(
  httpServer: Server,
  lookup: CallMediaLookup,
  originAllowed: (req: IncomingMessage) => boolean = isOriginAllowed,
): { close(): void } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });
  onUpgrade(httpServer, PATH, originAllowed, ({ req, socket, head, url }) => {
    if (!callsEnabled()) return rejectUpgrade(socket, "409 Conflict");
    const grant = tickets.redeem(url.searchParams.get("ticket") ?? "", () => true);
    if (!grant) return rejectUpgrade(socket, "401 Unauthorized");
    const found = lookup(grant.userId, grant.callId);
    if (!found) return rejectUpgrade(socket, "404 Not Found");
    wss.handleUpgrade(req, socket, head, (ws) => void relay(ws, found.media));
  });
  return {
    close() {
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}

function relay(ws: WebSocket, media: LineMedia): void {
  const send = (payload: string) => {
    if (ws.readyState === ws.OPEN && ws.bufferedAmount < MAX_BUFFERED_BYTES) ws.send(payload);
  };
  const offAudio = media.onAudio((chunk) => {
    if (ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount >= MAX_BUFFERED_BYTES) return;
    ws.send(chunk, { binary: true });
  });
  const offSignal = media.onSignal((signal: LineSignal) => send(JSON.stringify({ type: signal })));

  ws.on("message", (data, isBinary) => {
    if (!isBinary) return;
    try {
      media.sendAudio(data as Buffer);
    } catch (error) {
      logger.warn({ error }, "Calls: could not forward call audio");
    }
  });
  ws.on("close", () => {
    offAudio();
    offSignal();
  });
  ws.on("error", (error) => logger.debug({ error }, "Calls relay socket error"));
  send(JSON.stringify({ type: "ready" }));
}
