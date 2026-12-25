import { act } from "@testing-library/react";
import { botStreams } from "../../../apps/web/src/shared/api/bots";
import {
  fillPath,
  type Endpoint,
  type EventStream,
  type PathParams,
  type StreamEvent,
} from "../../../apps/web/src/shared/api/endpoint";
import type { BotStreamEvent } from "../../../apps/web/src/client/lib/chat-types";
import { sseTransport } from "./api";

interface OpenStream {
  onEvent(event: unknown): void;
  onOpen?(): void;
  onDrop?(): void;
  onRefused?(status: number): void;
}

type AnyStream = Endpoint<"get", string, EventStream<unknown>>;
type Params = Readonly<Record<string, string | number>>;

const open = new Map<string, OpenStream>();
const opening = new Map<string, unknown[]>();
export const openedPaths: string[] = [];

const keyOf = (route: AnyStream, params: Params = {}) => fillPath(route.path, params);

export const sseModule = {
  subscribeSse(route: AnyStream, { params, ...stream }: OpenStream & { params?: Params }) {
    const path = keyOf(route, params);
    open.set(path, stream);
    openedPaths.push(path);
    const first = opening.get(path);
    if (first) {
      queueMicrotask(() =>
        act(() => {
          if (open.get(path) !== stream) return;
          stream.onOpen?.();
          for (const event of first) stream.onEvent(event);
        }),
      );
    }
    return {
      close() {
        if (open.get(path) === stream) open.delete(path);
      },
    };
  },
};

export function streamAt<S extends AnyStream>(
  route: S,
  ...params: S extends Endpoint<"get", infer P, EventStream<unknown>>
    ? [keyof PathParams<P>] extends [never]
      ? []
      : [PathParams<P>]
    : never
): {
  readonly isOpen: boolean;
  send(...events: StreamEvent<S>[]): void;
  drop(): void;
  refuse(status: number): void;
} {
  const path = keyOf(route, (params as Params[])[0]);
  const current = () => {
    const stream = open.get(path);
    if (!stream) throw new Error(`No open stream at ${path}`);
    return stream;
  };
  return {
    get isOpen() {
      return open.has(path) || sseTransport.isOpen(path);
    },
    send(...events) {
      if (open.has(path)) {
        act(() => {
          const stream = current();
          for (const event of events) stream.onEvent(event);
        });
        return;
      }
      sseTransport.send(path, events);
    },
    drop() {
      act(() => open.get(path)?.onDrop?.());
    },
    refuse(status) {
      if (open.has(path)) {
        act(() => current().onRefused?.(status));
        return;
      }
      sseTransport.refuse(path, status);
    },
  };
}

export function openingWith<S extends AnyStream>(
  route: S,
  params: Params,
  ...events: StreamEvent<S>[]
): void {
  const path = keyOf(route, params);
  opening.set(path, events);
  sseTransport.openingWith(path, events);
}

export function botStream(botId: string) {
  const path = keyOf(botStreams.chat, { id: botId });
  const stream = streamAt(botStreams.chat, { id: botId });
  return {
    get isOpen() {
      return stream.isOpen;
    },
    send(...events: BotStreamEvent[]) {
      if (open.has(path)) act(() => open.get(path)?.onOpen?.());
      stream.send(...events);
    },
    refuse: stream.refuse,
  };
}

export async function flushSse(): Promise<void> {
  await act(async () => {
    await sseTransport.flush();
  });
}
