import type { Duplex } from "node:stream";
import type { WebSocket } from "ws";
import { createRfbInputWatch, createRfbViewOnlyFilter, RfbViewOnlyError } from "./rfb-view-only";

const PING_INTERVAL_MS = 30_000;
const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;

export interface LiveViewSource {
  openStream(): Promise<Duplex>;
}

export interface ServeLiveViewOptions {
  input: "view-only" | "allowed";
  onInput?: () => void;
  onActivity?: () => void;
  onOpenError?: (error: unknown) => void;
  label?: string;
}

function bytesOf(data: Buffer | ArrayBuffer | Buffer[]): Buffer {
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.isBuffer(data) ? data : Buffer.from(data);
}

export async function serveLiveView(
  ws: WebSocket,
  view: LiveViewSource,
  options: ServeLiveViewOptions,
): Promise<void> {
  const viewOnly = options.input === "view-only";
  const filter = viewOnly ? createRfbViewOnlyFilter() : undefined;
  const watch = !viewOnly && options.onInput ? createRfbInputWatch(options.onInput) : undefined;
  let stream: Duplex;
  try {
    stream = await view.openStream();
  } catch (error) {
    options.onOpenError?.(error);
    ws.close(1011, `Could not reach the ${options.label ?? "live"} display`);
    return;
  }
  if (ws.readyState !== ws.OPEN) {
    stream.destroy();
    return;
  }

  await new Promise<void>((resolve) => {
    let alive = true;
    const ping = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      ws.ping();
      options.onActivity?.();
    }, PING_INTERVAL_MS);
    ws.on("pong", () => {
      alive = true;
    });

    stream.on("data", (chunk: Buffer) => {
      if (ws.readyState !== ws.OPEN) return;
      ws.send(chunk, { binary: true }, () => {
        if (ws.bufferedAmount < MAX_BUFFERED_BYTES) stream.resume();
      });
      if (ws.bufferedAmount >= MAX_BUFFERED_BYTES) stream.pause();
    });
    ws.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
      if (ws.readyState !== ws.OPEN) return;
      const raw = bytesOf(data);
      let bytes = raw;
      if (filter) {
        try {
          bytes = filter.push(raw);
        } catch (error) {
          if (!(error instanceof RfbViewOnlyError)) throw error;
          ws.close(1008, "View only");
          return;
        }
        if (bytes.length === 0) return;
      }
      watch?.push(raw);
      if (!stream.write(bytes)) {
        ws.pause();
        stream.once("drain", () => ws.resume());
      }
    });

    const finish = () => {
      clearInterval(ping);
      stream.destroy();
      if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close();
      resolve();
    };
    stream.once("close", finish);
    stream.on("error", () => undefined);
    ws.once("close", finish);
    ws.on("error", () => undefined);
  });
}
