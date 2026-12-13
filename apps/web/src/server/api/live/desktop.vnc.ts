import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { serveLiveView } from "@tiny-agents/live-view/server";
import { WebSocketServer, type WebSocket } from "ws";
import { logger } from "@groot/core/logger";
import { holdLiveAccess, type LiveGrant } from "../people/live-access";
import {
  createTicketStore,
  isOriginAllowed,
  onUpgrade,
  rejectUpgrade,
  type TicketStore,
} from "../ws/upgrade";

const MAX_VIEWERS_PER_BOT = 4;
const MAX_FRAME_BYTES = 16 * 1024 * 1024;
const TICKET_RATE_LIMIT = 10;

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

interface LiveVncOptions<B, P> {
  kind: "browser" | "computer";
  resolve(ticket: B | P): VncTarget | undefined;
}

export interface LiveVncAttachOptions {
  isOriginAllowed?: (req: IncomingMessage) => boolean;
}

export function createLiveVnc<
  B extends LiveGrant & { botId: string },
  P extends LiveGrant & { profile: string },
>({ kind, resolve }: LiveVncOptions<B, P>) {
  const limits = {
    perUserLimit: TICKET_RATE_LIMIT,
    limitMessage: "Too many VNC tickets requested. Wait a moment.",
  };
  const botTickets = createTicketStore<B>(limits);
  const pageTickets = createTicketStore<P>(limits);
  return {
    issueBot: (input: B): string => botTickets.issue(input),
    issuePage: (input: P): string => pageTickets.issue(input),
    redeemBot: (ticket: string, botId: string): B | undefined =>
      botTickets.redeem(ticket, (found) => found.botId === botId),
    redeemPage: (ticket: string, profile: string): P | undefined =>
      pageTickets.redeem(ticket, (found) => found.profile === profile),
    reset(): void {
      botTickets.reset();
      pageTickets.reset();
    },
    attach(httpServer: Server, options: LiveVncAttachOptions = {}): { close(): void } {
      const bots = attachVncBridge<B>(httpServer, {
        path: new RegExp(`^/api/v1/bots/([^/]+)/${kind}/vnc$`),
        tickets: botTickets,
        scope: (ticket) => ticket.botId,
        kind,
        isOriginAllowed: options.isOriginAllowed,
        resolve,
      });
      const page = attachVncBridge<P>(httpServer, {
        path: new RegExp(`^/api/v1/${kind}/([^/]+)/vnc$`),
        tickets: pageTickets,
        scope: (ticket) => ticket.profile,
        kind,
        isOriginAllowed: options.isOriginAllowed,
        resolve,
      });
      return {
        close() {
          bots.close();
          page.close();
        },
      };
    },
  };
}
