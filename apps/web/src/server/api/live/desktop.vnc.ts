import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { serveLiveView } from "@tiny-agents/live-view/server";
import { WebSocketServer, type WebSocket } from "ws";
import { logger } from "@groot/core/logger";
import { holdLiveAccess, type LiveGrant } from "../people/live-access";
import { isOriginAllowed, onUpgrade, rejectUpgrade, type TicketStore } from "../ws/upgrade";

const MAX_VIEWERS_PER_BOT = 4;
const MAX_FRAME_BYTES = 16 * 1024 * 1024;

export interface VncTarget {
  openStream(): Promise<Duplex>;
  touch(): void;
  ownerInput(): void;
}

export interface VncBridgeOptions<T extends LiveGrant> {
  path: RegExp;
  scope(ticket: T): string;
  tickets: TicketStore<T>;
  resolve(ticket: T): VncTarget | undefined;
  kind: string;
  isOriginAllowed?: (req: IncomingMessage) => boolean;
}

export function attachVncBridge<T extends LiveGrant>(
  httpServer: Server,
  options: VncBridgeOptions<T>,
): { close(): void } {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
  const originAllowed = options.isOriginAllowed ?? isOriginAllowed;
  const viewers = new Map<string, number>();

  onUpgrade(httpServer, options.path, originAllowed, ({ req, socket, head, url, params }) => {
    const botId = params[0]!;
    const ticket = options.tickets.redeem(
      url.searchParams.get("ticket") ?? "",
      (found) => options.scope(found) === botId,
    );
    if (!ticket) return rejectUpgrade(socket, "401 Unauthorized");

    const target = options.resolve(ticket);
    if (!target) return rejectUpgrade(socket, "404 Not Found");
    if ((viewers.get(botId) ?? 0) >= MAX_VIEWERS_PER_BOT) {
      return rejectUpgrade(socket, "429 Too Many Requests");
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      viewers.set(botId, (viewers.get(botId) ?? 0) + 1);
      const release = holdLiveAccess(ticket, () => revoke(ws));
      void serveLiveView(ws, target, {
        input: ticket.viewOnly === true ? "view-only" : "allowed",
        onInput: () => target.ownerInput(),
        onActivity: () => target.touch(),
        onOpenError: (error) =>
          logger.warn({ err: error, botId }, `${options.kind} VNC stream failed to open`),
        label: options.kind,
      }).finally(() => {
        release();
        const left = (viewers.get(botId) ?? 1) - 1;
        if (left > 0) viewers.set(botId, left);
        else viewers.delete(botId);
      });
    });
  });

  return {
    close() {
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}

const REVOKE_CLOSE_GRACE_MS = 1_000;

function revoke(ws: WebSocket): void {
  ws.close(1008, "Access removed");
  setTimeout(() => ws.terminate(), REVOKE_CLOSE_GRACE_MS).unref();
}
