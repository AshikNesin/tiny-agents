import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { subscribeSse } from "@/lib/sse";

function hangingFetch() {
  const calls: AbortSignal[] = [];
  const fetchMock = vi.fn((_url: string, init: RequestInit) => {
    calls.push(init.signal!);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        init.signal!.addEventListener("abort", () =>
          controller.error(new DOMException("aborted", "AbortError")),
        );
      },
    });
    return Promise.resolve(new Response(body, { status: 200 }));
  });
  return { fetchMock, calls };
}

const tick = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

let visibility: DocumentVisibilityState = "visible";
const showTab = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("subscribeSse", () => {
  beforeEach(() => {
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("follows every stream of the tab over one connection, each event to its own subscriber", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        urls.push(url);
        const frames = [
          'data: {"stream":1,"event":{"type":"snapshot","n":2}}',
          'data: {"stream":0,"event":{"type":"activity","n":1}}',
        ];
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(frames.join("\n\n") + "\n\n"));
          },
        });
        return Promise.resolve(new Response(body, { status: 200 }));
      }),
    );
    const feed: unknown[] = [];
    const chat: unknown[] = [];

    const first = subscribeSse("/api/v1/events", (event) => feed.push(event));
    const second = subscribeSse("/api/v1/bots/b1/stream", (event) => chat.push(event));
    await tick();

    expect(urls).toEqual([
      "/api/v1/streams?path=%2Fapi%2Fv1%2Fevents&path=%2Fapi%2Fv1%2Fbots%2Fb1%2Fstream",
    ]);
    expect(feed).toEqual([{ type: "activity", n: 1 }]);
    expect(chat).toEqual([{ type: "snapshot", n: 2 }]);
    first.close();
    second.close();
  });

  it("drops the stream when the browser goes offline and reconnects as soon as it is back", async () => {
    const { fetchMock, calls } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const onOpen = vi.fn();
    const onDrop = vi.fn();
    const connection = subscribeSse("/api/v1/events", () => undefined, { onOpen, onDrop });
    await tick();
    expect(onOpen).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("offline"));
    await tick();
    expect(calls[0].aborted).toBe(true);
    expect(onDrop).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("online"));
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledTimes(2);
    connection.close();
    expect(calls[1].aborted).toBe(true);
  });

  it("gives its connection back while the tab is hidden, and reconnects at once when shown", async () => {
    const { fetchMock, calls } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const onOpen = vi.fn();
    const connection = subscribeSse("/api/v1/events", () => undefined, { onOpen });
    await tick();
    expect(onOpen).toHaveBeenCalledTimes(1);

    showTab("hidden");
    await tick();
    expect(calls[0].aborted).toBe(true);
    await tick(1_700);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    showTab("visible");
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onOpen).toHaveBeenCalledTimes(2);
    connection.close();
  });

  it("does not connect at all from a tab opened in the background until it is shown", async () => {
    const { fetchMock } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    visibility = "hidden";
    const connection = subscribeSse("/api/v1/events", () => undefined);
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    showTab("visible");
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    connection.close();
  });
});
