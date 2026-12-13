import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { routes } from "../routes";

const STREAMS_PATH = "/api/v1/streams";
const MAX_STREAMS = 12;
const MAX_BUFFERED_BYTES = 2 * 1024 * 1024;

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
} as const;

type FetchApp = (request: Request, env: unknown) => Response | Promise<Response>;

const encoder = new TextEncoder();
const decoder = () => new TextDecoder();

function ignoreReaderAlreadyClosed(error: unknown): void {
  logger.debug({ error }, "Streams: a stream had already closed when the connection did");
}

const retried = (status: number) => status === 429 || status >= 500;

function checkPaths(paths: string[]): void {
  if (paths.length === 0) throw Boom.badRequest("Name at least one stream with ?path=");
  if (paths.length > MAX_STREAMS) {
    throw Boom.badRequest(`At most ${MAX_STREAMS} streams fit one connection`);
  }
  for (const path of paths) {
    if (!path.startsWith("/api/v1/") || path.startsWith(STREAMS_PATH)) {
      throw Boom.badRequest(`Not a stream this connection can follow: ${path}`);
    }
  }
}

export function streamsRoutes(fetchApp: FetchApp) {
  const router = routes();
  router.get("/streams", (c) => {
    const paths = c.req.queries("path") ?? [];
    checkPaths(paths);
    const origin = new URL(c.req.url).origin;
    const headers = new Headers(c.req.raw.headers);
    headers.set("accept", "text/event-stream");
    const stop = new AbortController();
    c.req.raw.signal?.addEventListener("abort", () => stop.abort(), { once: true });

    const body = new ReadableStream<Uint8Array>(
      {
        start(controller) {
          const finish = () => {
            if (stop.signal.aborted) return;
            stop.abort();
            try {
              controller.close();
            } catch (error) {
              logger.debug({ error }, "Streams: closed after the client went away");
            }
          };
          const frame = (stream: number, body: string) => {
            if (stop.signal.aborted) return;
            if (controller.desiredSize !== null && controller.desiredSize <= 0) return finish();
            controller.enqueue(encoder.encode(`data: {"stream":${stream},${body}}\n\n`));
          };
          const send = (stream: number, event: string) => frame(stream, `"event":${event}`);
          const follow = async (path: string, stream: number) => {
            const response = await fetchApp(
              new Request(origin + path, { headers, signal: stop.signal }),
              c.env,
            );
            const isStream = response.headers.get("content-type")?.startsWith("text/event-stream");
            if (!response.ok || !response.body || !isStream) {
              void response.body?.cancel();
              frame(stream, `"refused":${response.status}`);
              if (retried(response.status)) finish();
              return;
            }
            const reader = response.body.getReader();
            stop.signal.addEventListener(
              "abort",
              () => void reader.cancel().catch(ignoreReaderAlreadyClosed),
              {
                once: true,
              },
            );
            const text = decoder();
            let buffer = "";
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += text.decode(value, { stream: true });
              let boundary: number;
              while ((boundary = buffer.indexOf("\n\n")) !== -1) {
                const frame = buffer.slice(0, boundary);
                buffer = buffer.slice(boundary + 2);
                for (const line of frame.split("\n")) {
                  const payload = line.startsWith("data:") ? line.slice(5).trim() : "";
                  if (payload) send(stream, payload);
                }
              }
            }
            finish();
          };
          paths.forEach((path, stream) => {
            follow(path, stream).catch((error: unknown) => {
              if (!stop.signal.aborted) logger.warn({ error, path }, "Streams: a stream failed");
              finish();
            });
          });
        },
        cancel() {
          stop.abort();
        },
      },
      new ByteLengthQueuingStrategy({ highWaterMark: MAX_BUFFERED_BYTES }),
    );
    return new Response(body, { status: 200, headers: SSE_HEADERS });
  });
  return router.hono;
}
