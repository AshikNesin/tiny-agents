import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type { ClaudeAuthStatus } from "./auth";
import { createBotHandler } from "./bot-handler";
import { CodingBook } from "./coding";
import { createCodingHandler } from "./coding-handler";
import { DEFAULT_CODING_LIMITS, type CodingLimits } from "./coding-protocol";
import type { CodingSdk } from "./coding-sdk";
import { assertNoOverrides } from "./guards";
import type { Timings } from "./protocol";
import type { ModelLister } from "./sdk";
import { SessionBook, type QueryFactory } from "./sessions";
import { Audience, Peer, type ProtocolHandler } from "./socket-handler";
import type { ArmTimer } from "./tool-proxy";

export interface ClaudeWorkerServerOptions {
  token: string;
  query: QueryFactory;
  listModels?: ModelLister;
  authStatus: () => Promise<ClaudeAuthStatus>;
  env?: Record<string, string | undefined>;
  timings: Timings;
  port?: number;
  now?: () => number;
  arm?: ArmTimer;
  sweepMs?: number;
  coding?: {
    sdk: CodingSdk;
    limits?: CodingLimits;
    uploadsDir?: string;
    home?: string;
    schedule?: (fn: () => void, ms: number) => () => void;
  };
}

export interface ClaudeWorkerServer {
  port: number;
  url: string;
  close: () => Promise<void>;
}

const BIND_HOST = "127.0.0.1";

export function assertWorkerToken(token: string): void {
  if (!is32ByteSecret(token)) {
    throw new Error(
      "The worker's token must be a 32-byte secret, piped to the worker's stdin by the app " +
        "that starts it on the sandbox.",
    );
  }
}

export function is32ByteSecret(token: string): boolean {
  if (Buffer.byteLength(token) === 32) return true;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(token)) return false;
  const decoded = Buffer.from(token, "base64");
  if (decoded.length !== 32) return false;
  const canonical = decoded.toString("base64").replace(/=+$/, "");
  return canonical === token.replace(/=+$/, "");
}

export function bearerMatches(presented: string, expected: string): boolean {
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function bearerOf(req: IncomingMessage): string {
  const header = req.headers.authorization;
  if (typeof header !== "string") return "";
  const match = /^Bearer (.+)$/.exec(header);
  return match?.[1] ?? "";
}

export async function createClaudeWorkerServer(
  options: ClaudeWorkerServerOptions,
): Promise<ClaudeWorkerServer> {
  assertWorkerToken(options.token);
  const env = options.env ?? {};
  assertNoOverrides(env);
  const now = options.now ?? Date.now;
  const bootId = randomUUID();
  const sockets = new Set<WebSocket>();
  const everyone = new Audience();
  const codingPeers = new Audience();
  const codingLimits = options.coding?.limits ?? DEFAULT_CODING_LIMITS;
  const handlers: ProtocolHandler[] = [
    createCodingHandler({
      book: options.coding
        ? new CodingBook({
            sdk: options.coding.sdk,
            home: options.coding.home,
            env,
            limits: codingLimits,
            authStatus: options.authStatus,
            now,
            schedule: options.coding.schedule,
          })
        : undefined,
      audience: codingPeers,
      bootId,
      limits: codingLimits,
      uploadsDir: options.coding?.uploadsDir,
      home: options.coding?.home,
    }),
    createBotHandler({
      book: new SessionBook(options.query, options.timings, options.arm),
      everyone,
      env,
      authStatus: options.authStatus,
      now,
      ...(options.listModels ? { listModels: options.listModels } : {}),
    }),
  ];

  const httpServer = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    if (!bearerMatches(bearerOf(req), options.token)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws) => {
    sockets.add(ws);
    const peer = new Peer(ws);
    everyone.add(peer);
    let lastRx = now();
    const mark = () => {
      lastRx = now();
    };
    peer.send({ type: "welcome", bootId });
    const timer = setInterval(() => {
      if (now() - lastRx >= options.timings.silenceCloseMs) {
        ws.close(4408, "silence");
        return;
      }
      if (ws.readyState === ws.OPEN) {
        ws.ping();
        peer.send({ type: "ping" });
      }
    }, options.timings.pingIntervalMs);

    ws.on("pong", mark);
    ws.on("message", (data) => {
      mark();
      void dispatch(String(data), peer);
    });
    ws.on("close", () => {
      clearInterval(timer);
      sockets.delete(ws);
      everyone.delete(peer);
      codingPeers.delete(peer);
    });
  });

  async function dispatch(raw: string, peer: Peer): Promise<void> {
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      peer.send({ type: "error", code: "bad_message", message: "Message is not JSON." });
      return;
    }
    const frame = message && typeof message === "object" ? (message as { type?: unknown }) : {};
    if (frame.type === "pong") return;
    if (frame.type === "ping" && Object.keys(frame).length === 1) {
      peer.send({ type: "pong" });
      return;
    }
    await handlers.find((handler) => handler.claims(message))?.handle(message, peer);
  }

  const sweep = setInterval(() => {
    for (const handler of handlers) handler.sweep(now());
  }, options.sweepMs ?? 60_000);
  sweep.unref?.();

  await new Promise<void>((resolve) => {
    httpServer.listen(options.port ?? 0, BIND_HOST, () => resolve());
  });
  const address = httpServer.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    port,
    url: `ws://${BIND_HOST}:${port}`,
    close: () =>
      new Promise((resolve) => {
        clearInterval(sweep);
        for (const handler of handlers) handler.close();
        for (const socket of sockets) socket.close();
        wss.close();
        httpServer.close(() => resolve());
      }),
  };
}
