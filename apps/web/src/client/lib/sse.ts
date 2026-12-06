import { parseJson } from "@tiny-agents/std";
import { z } from "zod";

export interface SseConnection {
  close(): void;
}

const STREAMS_PATH = "/api/v1/streams";

interface Subscriber {
  path: string;
  onEvent: (event: unknown) => void;
  onOpen?: () => void;
  onDrop?: () => void;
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

function reportUnlessDropped(path: string, error: unknown): void {
  if (error instanceof TypeError) return;
  if (error instanceof DOMException && error.name === "AbortError") return;
  console.error(`The event stream ${path} failed; reconnecting`, error);
}

const frameSchema = z.object({ stream: z.number().int(), event: z.unknown() });

const subscribers: Subscriber[] = [];
let shared: SseConnection | undefined;
let regrouping = false;

function regroup(): void {
  shared?.close();
  shared = undefined;
  if (regrouping) return;
  regrouping = true;
  queueMicrotask(() => {
    regrouping = false;
    if (subscribers.length === 0) return;
    const group = [...subscribers];
    const live = (subscriber: Subscriber | undefined) =>
      subscriber && subscribers.includes(subscriber) ? subscriber : undefined;
    const query = new URLSearchParams(group.map((subscriber) => ["path", subscriber.path]));
    shared = connect(`${STREAMS_PATH}?${query}`, {
      onFrame(payload) {
        let frame: z.infer<typeof frameSchema>;
        try {
          frame = parseJson("A stream event", payload, frameSchema);
        } catch (error) {
          console.warn("Skipped a stream event", error);
          return;
        }
        const subscriber = live(group[frame.stream]);
        if (subscriber) deliver(subscriber, frame.event);
      },
      onRefused(status) {
        for (const subscriber of group) {
          if (live(subscriber)) deliver(subscriber, { type: "error", message: `SSE ${status}` });
        }
      },
      onOpen: () => group.forEach((subscriber) => live(subscriber)?.onOpen?.()),
      onDrop: () => group.forEach((subscriber) => live(subscriber)?.onDrop?.()),
    });
  });
}

export function subscribeSse(
  path: string,
  onEvent: (event: unknown) => void,
  opts: {
    signal?: AbortSignal;
    onOpen?: () => void;
    onDrop?: () => void;
  } = {},
): SseConnection {
  const subscriber: Subscriber = { path, onEvent, onOpen: opts.onOpen, onDrop: opts.onDrop };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    opts.signal?.removeEventListener("abort", close);
    subscribers.splice(subscribers.indexOf(subscriber), 1);
    regroup();
  };
  if (opts.signal?.aborted) return { close };
  opts.signal?.addEventListener("abort", close, { once: true });
  subscribers.push(subscriber);
  regroup();
  return { close };
}

function connect(
  path: string,
  opts: {
    onFrame: (payload: string) => void;
    onRefused: (status: number) => void;
    onOpen: () => void;
    onDrop: () => void;
  },
): SseConnection {
  const controller = new AbortController();

  let attempt: AbortController | undefined;
  let wake: (() => void) | undefined;
  const onOffline = () => attempt?.abort();
  const onOnline = () => wake?.();
  window.addEventListener("offline", onOffline);
  window.addEventListener("online", onOnline);
  const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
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
