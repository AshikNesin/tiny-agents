import { afterEach, vi } from "vite-plus/test";

const BASE = "/api/v1";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface FakeRequest<Body = unknown> {
  method: Method;
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Body;
  headers: Headers;
  keepalive: boolean;
}

type Reply = (request: FakeRequest) => unknown;

interface Route {
  method: Method;
  pattern: RegExp;
  names: string[];
  reply: Reply;
  once: boolean;
}

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = `HTTP_${status}`,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function compile(path: string): { pattern: RegExp; names: string[] } {
  const names: string[] = [];
  const source = path
    .split("/")
    .map((part) => {
      if (!part.startsWith(":")) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push(part.slice(1));
      return "([^/]+)";
    })
    .join("/");
  return { pattern: new RegExp(`^${source}$`), names };
}

function bodyOf(init: RequestInit | undefined): unknown {
  if (init?.body === undefined || init.body === null) return undefined;
  if (typeof init.body === "string") return JSON.parse(init.body);
  return init.body;
}

function envelope(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const encoder = new TextEncoder();

interface StreamConn {
  paths: string[];
  controller: ReadableStreamDefaultController<Uint8Array>;
  waiters: (() => void)[];
  dirty: boolean;
}

const sseConnections = new Set<StreamConn>();
const sseOpening = new Map<string, unknown[]>();
const ssePending = new Map<string, unknown[]>();
const ssePendingWaiters = new Map<string, (() => void)[]>();

const stripBase = (path: string) => (path.startsWith(BASE) ? path.slice(BASE.length) : path);

function resolveAll(waiters: (() => void)[]): void {
  for (const resolve of waiters.splice(0)) resolve();
}

function enqueueFrame(
  controller: ReadableStreamDefaultController<Uint8Array>,
  frame: { stream: number; event: unknown } | { stream: number; refused: number },
): void {
  controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`));
}

export const sseTransport = {
  openingWith(path: string, events: unknown[]): void {
    sseOpening.set(stripBase(path), events);
  },
  send(path: string, events: unknown[]): void {
    const key = stripBase(path);
    let delivered = false;
    for (const conn of sseConnections) {
      const index = conn.paths.indexOf(key);
      if (index === -1) continue;
      delivered = true;
      conn.dirty = true;
      for (const event of events) enqueueFrame(conn.controller, { stream: index, event });
    }
    if (!delivered) {
      const queue = ssePending.get(key) ?? [];
      queue.push(...events);
      ssePending.set(key, queue);
    }
  },
  flush(): Promise<void> {
    const waiting: Promise<void>[] = [];
    for (const key of ssePending.keys()) {
      waiting.push(
        new Promise<void>((resolve) => {
          const list = ssePendingWaiters.get(key) ?? [];
          list.push(resolve);
          ssePendingWaiters.set(key, list);
        }),
      );
    }
    for (const conn of sseConnections) {
      if (!conn.dirty) continue;
      waiting.push(
        new Promise<void>((resolve) => {
          conn.waiters.push(resolve);
        }),
      );
    }
    if (waiting.length === 0) return Promise.resolve();
    return Promise.all(waiting).then(() => undefined);
  },
  refuse(path: string, status: number): void {
    const key = stripBase(path);
    for (const conn of sseConnections) {
      const index = conn.paths.indexOf(key);
      if (index !== -1) {
        conn.dirty = true;
        enqueueFrame(conn.controller, { stream: index, refused: status });
      }
    }
  },
  isOpen(path: string): boolean {
    const key = stripBase(path);
    for (const conn of sseConnections) {
      if (conn.paths.includes(key)) return true;
    }
    return false;
  },
};

afterEach(() => {
  for (const conn of sseConnections) resolveAll(conn.waiters);
  for (const list of ssePendingWaiters.values()) resolveAll(list);
  sseConnections.clear();
  sseOpening.clear();
  ssePending.clear();
  ssePendingWaiters.clear();
  vi.unstubAllGlobals();
});

export function fakeApi() {
  const routes: Route[] = [];
  const requests: FakeRequest[] = [];

  const on = (method: Method) => {
    const add =
      (once: boolean) =>
      <Body = unknown>(path: string, reply: (request: FakeRequest<Body>) => unknown) => {
        routes.unshift({ method, ...compile(path), reply: reply as Reply, once });
      };
    return Object.assign(add(false), { once: add(true) });
  };

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString(), "http://app.test");
    const method = (init?.method ?? "GET").toUpperCase() as Method;
    const path = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;
    const route = routes.find(
      (candidate) => candidate.method === method && candidate.pattern.test(path),
    );
    const headers = new Headers(init?.headers);
    if (
      !route &&
      method === "GET" &&
      path === "/streams" &&
      headers.get("accept") === "text/event-stream"
    ) {
      const paths = url.searchParams.getAll("path").map(stripBase);
      let conn: StreamConn;
      const body = new ReadableStream<Uint8Array>(
        {
          start(controller) {
            conn = { paths, controller, waiters: [], dirty: false };
            sseConnections.add(conn);
            const abort = () => {
              sseConnections.delete(conn);
              conn.dirty = false;
              resolveAll(conn.waiters);
              controller.error(new DOMException("aborted", "AbortError"));
            };
            if (init?.signal?.aborted) {
              abort();
              return;
            }
            init?.signal?.addEventListener("abort", abort, { once: true });
            for (let i = 0; i < paths.length; i++) {
              const p = paths[i]!;
              const opening = sseOpening.get(p);
              if (opening) {
                conn.dirty = true;
                for (const event of opening) enqueueFrame(controller, { stream: i, event });
              }
              const pending = ssePending.get(p);
              if (pending) {
                ssePending.delete(p);
                conn.dirty = true;
                for (const event of pending) enqueueFrame(controller, { stream: i, event });
              }
              const pendingWaiters = ssePendingWaiters.get(p);
              if (pendingWaiters) {
                ssePendingWaiters.delete(p);
                conn.waiters.push(...pendingWaiters);
              }
            }
          },
          pull() {
            conn.dirty = false;
            resolveAll(conn.waiters);
          },
        },
        { highWaterMark: 0 },
      );
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    const match = route?.pattern.exec(path);
    const request: FakeRequest = {
      method,
      path,
      params: Object.fromEntries(
        (route?.names ?? []).map((name, at) => [name, decodeURIComponent(match![at + 1]!)]),
      ),
      query: url.searchParams,
      body: bodyOf(init),
      headers,
      keepalive: init?.keepalive === true,
    };
    requests.push(request);
    if (route?.once) routes.splice(routes.indexOf(route), 1);
    if (!route) {
      return envelope(501, {
        success: false,
        error: {
          code: "NO_FAKE",
          message: `No fake for ${method} ${path}. Declare it on fakeApi() in this test.`,
        },
      });
    }
    try {
      const data = await route.reply(request);
      return data === undefined
        ? new Response(null, { status: 204 })
        : envelope(200, { success: true, data });
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      return envelope(error.status, {
        success: false,
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
  });

  return {
    get: on("GET"),
    post: on("POST"),
    put: on("PUT"),
    patch: on("PATCH"),
    delete: on("DELETE"),
    requests,
    sent: <Body = unknown>(method: Method, path: string) =>
      requests.filter(
        (request): request is FakeRequest<Body> =>
          request.method === method && request.path === path,
      ),
  };
}
