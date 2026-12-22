import type { Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { logger } from "@groot/core/logger";
import { connectExtension } from "@tiny-agents/browser-sdk/extension";
import { ownChromeSocketPath } from "../../../shared/api/own-chrome";
import { holdLiveAccess } from "../people/live-access";
import { createTicketStore, onUpgrade, rejectUpgrade } from "../ws/upgrade";
import { handBack } from "./own-chrome.place";
import { chromeConnected } from "./own-chrome.service";

interface Ticket {
  userId: number;
  chromeId: string;
}

const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const PING_MS = 30_000;

const tickets = createTicketStore<Ticket>();
export const issueOwnChromeTicket = tickets.issue;

function keepAlive(socket: WebSocket): void {
  let answered = true;
  const timer = setInterval(() => {
    if (!answered) {
      socket.terminate();
      return;
    }
    answered = false;
    socket.ping();
  }, PING_MS);
  timer.unref();
  socket.on("pong", () => {
    answered = true;
  });
  socket.on("close", () => clearInterval(timer));
}

function accept(socket: WebSocket, { userId, chromeId }: Ticket): void {
  socket.on("error", (error) => logger.warn({ error }, "The owner's Chrome socket failed"));
  keepAlive(socket);
  const chrome = connectExtension({
    send: (text) => socket.send(text),
    onMessage: (listener) => socket.on("message", (data) => listener(String(data))),
    onClose: (listener) => socket.on("close", listener),
    close: () => socket.close(),
  });
  chrome.onClose(holdLiveAccess({ userId }, chrome.close));
  chrome.onEvent((event) => {
    if (event.event !== "handBack" || event.driver === undefined) return;
    handBack(event.driver).catch((error: unknown) =>
      logger.warn({ error }, "Could not hand the owner's Chrome back to the bot"),
    );
  });
  chromeConnected(chromeId, chrome);
}

export function attachOwnChrome(server: Server): { close(): void } {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  onUpgrade(
    server,
    new RegExp(`^${ownChromeSocketPath}$`),
    () => true,
    ({ req, socket, head, url }) => {
      const ticket = tickets.redeem(url.searchParams.get("ticket") ?? "", () => true);
      if (!ticket) return rejectUpgrade(socket, "401 Unauthorized");
      sockets.handleUpgrade(req, socket, head, (ws) => accept(ws, ticket));
    },
  );
  return {
    close() {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
    },
  };
}
