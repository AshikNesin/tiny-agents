import { apiClient } from "@groot/shell/lib/api";
import { parseJson } from "@tiny-agents/std";
import { z } from "zod";
import {
  fillPath,
  type Endpoint,
  type EventStream,
  type PathParams,
  type StreamEvent,
} from "../../shared/api/endpoint";

export interface SseConnection {
  close(): void;
}

const STREAMS_PATH = "/api/v1/streams";

interface Subscriber {
  path: string;
  onEvent: (event: unknown) => void;
  onOpen?: () => void;
  onDrop?: () => void;
  onRefused?: (status: number) => void;
  keepWhileHidden?: boolean;
}

function deliver(subscriber: Subscriber, event: unknown): void {
  try {
    subscriber.onEvent(event);
  } catch (error) {
    console.error(
      `A listener for ${subscriber.path} threw on an event; the stream stays open`,
      error,
    );
  }
}

function refuse(subscriber: Subscriber, status: number): void {
  try {
    subscriber.onRefused?.(status);
  } catch (error) {
    console.error(`A listener for ${subscriber.path} threw on a refusal`, error);
  }
}

function reportUnlessDropped(path: string, error: unknown): void {
  if (error instanceof TypeError) return;
  if (error instanceof DOMException && error.name === "AbortError") return;
  console.error(`The event stream ${path} failed; reconnecting`, error);
}

const frameSchema = z.union([
  z.object({ stream: z.number().int(), event: z.unknown() }),
  z.object({ stream: z.number().int(), refused: z.number().int() }),
]);

const SHRINK_SETTLE_MS = 250;

interface Lane {
  subscribers: Subscriber[];
  connected: Subscriber[];
  shared: SseConnection | undefined;
  regrouping: boolean;
  shrinkTimer: ReturnType<typeof setTimeout> | undefined;
}

const newLane = (): Lane => ({
  subscribers: [],
  connected: [],
  shared: undefined,
  regrouping: false,
  shrinkTimer: undefined,
});

const lanes = { app: newLane(), page: newLane() };

function regroup(lane: Lane): void {
  clearTimeout(lane.shrinkTimer);
  lane.shrinkTimer = undefined;
  if (lane.regrouping) return;
  lane.regrouping = true;
  queueMicrotask(() => {
    lane.regrouping = false;
    const { subscribers } = lane;
    const same =
      lane.shared !== undefined &&
      subscribers.length === lane.connected.length &&
      subscribers.every((subscriber, index) => lane.connected[index] === subscriber);
    if (same) return;
    lane.shared?.close();
    lane.shared = undefined;
    lane.connected = [];
    if (subscribers.length === 0) return;
    const group = [...subscribers];
    lane.connected = group;
    const live = (subscriber: Subscriber | undefined) =>
      subscriber && subscribers.includes(subscriber) ? subscriber : undefined;
    const query = new URLSearchParams(group.map((subscriber) => ["path", subscriber.path]));
    lane.shared = connect(`${STREAMS_PATH}?${query}`, {
      onFrame(payload) {
        let frame: z.infer<typeof frameSchema>;
        try {
          frame = parseJson("A stream event", payload, frameSchema);
        } catch (error) {
          console.warn("Skipped a stream event", error);
          return;
        }
        const subscriber = live(group[frame.stream]);
        if (!subscriber) return;
        if ("refused" in frame) refuse(subscriber, frame.refused);
        else deliver(subscriber, frame.event);
      },
      onRefused(status) {
        for (const subscriber of group) {
          const listening = live(subscriber);
          if (listening) refuse(listening, status);
        }
      },
      onOpen: () => group.forEach((subscriber) => live(subscriber)?.onOpen?.()),
      onDrop: () => group.forEach((subscriber) => live(subscriber)?.onDrop?.()),
      keepHidden: () => group.some((subscriber) => live(subscriber)?.keepWhileHidden === true),
    });
  });
}

function shrink(lane: Lane): void {
  if (lane.subscribers.length === 0) {
    lane.shared?.close();
    lane.shared = undefined;
    lane.connected = [];
  }
  if (lane.subscribers.length === 0 || lane.regrouping) {
    regroup(lane);
    return;
  }
  clearTimeout(lane.shrinkTimer);
  lane.shrinkTimer = setTimeout(() => regroup(lane), SHRINK_SETTLE_MS);
}

export function dropOpenStreams(): string[] {
  const open = Object.values(lanes).flatMap((lane) =>
    lane.subscribers.map((subscriber) => subscriber.path),
  );
  for (const lane of Object.values(lanes)) {
    lane.subscribers.length = 0;
    shrink(lane);
  }
  return open;
}

type AnyStream = Endpoint<"get", string, EventStream<unknown>>;

export type Subscription<S> =
  S extends Endpoint<"get", infer P, EventStream<unknown>>
    ? ([keyof PathParams<P>] extends [never]
        ? { params?: undefined }
        : { params: PathParams<P> }) & {
        onEvent: (event: StreamEvent<S>) => void;
        onOpen?: () => void;
        onDrop?: () => void;
        onRefused?: (status: number) => void;
        signal?: AbortSignal;
        forLife?: boolean;
        keepWhileHidden?: boolean;
      }
    : never;

interface PlainSubscription {
  params?: Readonly<Record<string, string | number>>;
  onEvent: (event: unknown) => void;
  onOpen?: () => void;
  onDrop?: () => void;
  onRefused?: (status: number) => void;
  signal?: AbortSignal;
  forLife?: boolean;
  keepWhileHidden?: boolean;
}

export function subscribeSse<S extends AnyStream>(
  route: S,
  subscription: Subscription<S>,
): SseConnection {
  const { params = {}, signal, forLife, ...listeners } = subscription as PlainSubscription;
  const lane = forLife ? lanes.app : lanes.page;
  const subscriber: Subscriber = {
    path: apiClient.url(fillPath(route.path, params)),
    ...listeners,
  };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    signal?.removeEventListener("abort", close);
    lane.subscribers.splice(lane.subscribers.indexOf(subscriber), 1);
    shrink(lane);
  };
  if (signal?.aborted) return { close };
  signal?.addEventListener("abort", close, { once: true });
  lane.subscribers.push(subscriber);
  regroup(lane);
  return { close };
}

function connect(
  path: string,
  opts: {
    onFrame: (payload: string) => void;
    onRefused: (status: number) => void;
    onOpen: () => void;
    onDrop: () => void;
    keepHidden: () => boolean;
  },
): SseConnection {
  const controller = new AbortController();

  let attempt: AbortController | undefined;
  let wake: (() => void) | undefined;
  const onOffline = () => attempt?.abort();
  const onOnline = () => wake?.();
  window.addEventListener("offline", onOffline);
  window.addEventListener("online", onOnline);
  const hidden = () =>
    !opts.keepHidden() && typeof document !== "undefined" && document.visibilityState === "hidden";
  const onVisibility = () => (hidden() ? attempt?.abort() : wake?.());
  document.addEventListener("visibilitychange", onVisibility);
  controller.signal.addEventListener("abort", () => {
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisibility);
  });
  const untilShown = () =>
    new Promise<void>((resolve) => {
      wake = resolve;
      controller.signal.addEventListener("abort", () => resolve(), { once: true });
    });

  void (async () => {
    let delayMs = 1500;
    while (!controller.signal.aborted) {
      if (hidden()) {
        await untilShown();
        wake = undefined;
        delayMs = 1500;
        continue;
      }
      let response: Response | undefined;
      attempt = new AbortController();
      const stop = () => attempt?.abort();
      controller.signal.addEventListener("abort", stop, { once: true });
      try {
        response = await fetch(path, {
          credentials: "include",
          headers: { Accept: "text/event-stream" },
          signal: attempt.signal,
        });
        if (!response.ok || !response.body) {
          opts.onRefused(response.status);
          if (response.status === 401 || response.status === 403) return;
        } else {
          opts.onOpen();
          delayMs = 1500;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let boundary: number;
            while ((boundary = buffer.indexOf("\n\n")) !== -1) {
              const frame = buffer.slice(0, boundary);
              buffer = buffer.slice(boundary + 2);
              for (const line of frame.split("\n")) {
                if (line.startsWith("data:")) {
                  const payload = line.slice(5).trim();
                  if (payload) opts.onFrame(payload);
                }
              }
            }
          }
        }
      } catch (error) {
        reportUnlessDropped(path, error);
      }
      controller.signal.removeEventListener("abort", stop);
      if (controller.signal.aborted) return;
      opts.onDrop();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, delayMs);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wake = undefined;
      delayMs = Math.min(delayMs * 2, 10_000);
    }
  })();

  return { close: () => controller.abort() };
}
