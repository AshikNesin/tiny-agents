import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { dropOpenStreams, subscribeSse } from "@/lib/sse";
import { botStreams } from "../../../apps/web/src/shared/api/bots";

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

    const first = subscribeSse(botStreams.events, { onEvent: (event) => feed.push(event) });
    const second = subscribeSse(botStreams.chat, {
      params: { id: "b1" },
      onEvent: (event) => chat.push(event),
    });
    await tick();

    expect(urls).toEqual([
      "/api/v1/streams?path=%2Fapi%2Fv1%2Fevents&path=%2Fapi%2Fv1%2Fbots%2Fb1%2Fstream",
    ]);
    expect(feed).toEqual([{ type: "activity", n: 1 }]);
    expect(chat).toEqual([{ type: "snapshot", n: 2 }]);
    first.close();
    second.close();
  });

  it("keeps the app-wide stream on its own connection while page streams come and go", async () => {
    const { fetchMock, calls } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const urls = () => fetchMock.mock.calls.map(([url]) => url);
    const feed = subscribeSse(botStreams.events, { forLife: true, onEvent: () => undefined });
    const first = subscribeSse(botStreams.chat, { params: { id: "b1" }, onEvent: () => undefined });
    await tick();
    first.close();
    const second = subscribeSse(botStreams.chat, {
      params: { id: "b2" },
      onEvent: () => undefined,
    });
    await tick();

    expect(urls()).toEqual([
      "/api/v1/streams?path=%2Fapi%2Fv1%2Fevents",
      "/api/v1/streams?path=%2Fapi%2Fv1%2Fbots%2Fb1%2Fstream",
      "/api/v1/streams?path=%2Fapi%2Fv1%2Fbots%2Fb2%2Fstream",
    ]);
    expect(calls[0].aborted).toBe(false);
    feed.close();
    second.close();
  });

  it("drops a page stream that closes while another stays only once things settle", async () => {
    const { fetchMock } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const kept = subscribeSse(botStreams.chat, { params: { id: "b1" }, onEvent: () => undefined });
    const gone = subscribeSse(botStreams.chat, { params: { id: "b2" }, onEvent: () => undefined });
    await tick();
    gone.close();
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await tick(300);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/v1/streams?path=%2Fapi%2Fv1%2Fbots%2Fb1%2Fstream&path=%2Fapi%2Fv1%2Fbots%2Fb2%2Fstream",
      "/api/v1/streams?path=%2Fapi%2Fv1%2Fbots%2Fb1%2Fstream",
    ]);
    kept.close();
  });

  it("tells a refused stream its status through onRefused, and gives it no event", async () => {
    const respond = (status: number, frames: string[]) =>
      vi.fn(() =>
        Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new TextEncoder().encode(frames.join("\n\n") + "\n\n"));
              },
            }),
            { status },
          ),
        ),
      );
    vi.stubGlobal(
      "fetch",
      respond(200, [
        'data: {"stream":0,"refused":404}',
        'data: {"stream":1,"event":{"type":"ping"}}',
      ]),
    );
    const events: unknown[] = [];
    const refused: Array<[string, number]> = [];
    const gone = subscribeSse(botStreams.chat, {
      params: { id: "gone" },
      onEvent: (event) => events.push(event),
      onRefused: (status) => refused.push(["gone", status]),
    });
    const feed = subscribeSse(botStreams.events, {
      onEvent: (event) => events.push(event),
      onRefused: (status) => refused.push(["feed", status]),
    });
    await tick();

    expect(refused).toEqual([["gone", 404]]);
    expect(events).toEqual([{ type: "ping" }]);
    gone.close();
    feed.close();
    await tick();

    vi.stubGlobal("fetch", respond(401, []));
    refused.length = 0;
    events.length = 0;
    const signedOut = subscribeSse(botStreams.events, {
      onEvent: (event) => events.push(event),
      onRefused: (status) => refused.push(["feed", status]),
    });
    await tick();

    expect(refused).toEqual([["feed", 401]]);
    expect(events).toEqual([]);
    signedOut.close();
  });

  it("tells every subscriber of a refused connection, even after one listener throws", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 401 })));
    vi.stubGlobal("fetch", fetchMock);
    const failed = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const refused: string[] = [];
    const first = subscribeSse(botStreams.events, {
      onEvent: () => undefined,
      onRefused: () => {
        refused.push("first");
        throw new Error("listener bug");
      },
    });
    const second = subscribeSse(botStreams.chat, {
      params: { id: "b1" },
      onEvent: () => undefined,
      onRefused: (status) => refused.push(`second ${status}`),
    });
    await tick();

    expect(refused).toEqual(["first", "second 401"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledWith(
      "A listener for /api/v1/events threw on a refusal",
      expect.any(Error),
    );
    first.close();
    second.close();
  });

  it("drops the stream when the browser goes offline and reconnects as soon as it is back", async () => {
    const { fetchMock, calls } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    const onOpen = vi.fn();
    const onDrop = vi.fn();
    const connection = subscribeSse(botStreams.events, {
      onEvent: () => undefined,
      onOpen,
      onDrop,
    });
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
    const connection = subscribeSse(botStreams.events, { onEvent: () => undefined, onOpen });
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
    const connection = subscribeSse(botStreams.events, { onEvent: () => undefined });
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
    showTab("visible");
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    connection.close();
  });

  it("names the streams still subscribed and closes their connection, so a test cannot leave one behind", async () => {
    const { fetchMock, calls } = hangingFetch();
    vi.stubGlobal("fetch", fetchMock);
    subscribeSse(botStreams.events, { forLife: true, onEvent: () => undefined });
    subscribeSse(botStreams.chat, { params: { id: "b1" }, onEvent: () => undefined });
    await tick();

    expect(dropOpenStreams()).toEqual(["/api/v1/events", "/api/v1/bots/b1/stream"]);
    expect(calls.map((signal) => signal.aborted)).toEqual([true, true]);
    expect(dropOpenStreams()).toEqual([]);

    subscribeSse(botStreams.chat, { params: { id: "b2" }, onEvent: () => undefined }).close();
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
