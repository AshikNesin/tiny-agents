import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  attachDictationWs,
  issueDictationTicket,
  resetDictationTicketsForTests,
} from "../../../apps/web/src/core-plugins/dictation/server/dictation.ws";
import type { DictationEngine } from "../../../apps/web/src/core-plugins/dictation/server/dictation.engine";
import { installAppForTests } from "../../../apps/web/src/server/app-root";
import { setFeature } from "../../../apps/web/src/server/api/options/features";
import { authToken } from "../fixtures";

await authToken("dictation-owner@example.com", 1);

function fakeEngine() {
  const fed: number[][] = [];
  let closed = false;
  const engine: DictationEngine = {
    open: async (onDownload) => {
      onDownload(40);
      onDownload(100);
      return {
        feed: async (pcm) => {
          fed.push([...pcm]);
          return { committed: "hello", tentative: ` world ${fed.length}` };
        },
        finish: async () => "Hello world.",
        close: () => {
          closed = true;
        },
      };
    },
  };
  return {
    engine,
    fed,
    get closed() {
      return closed;
    },
  };
}

describe("dictation WS", () => {
  let server: Server;
  let bridge: { close(): void };
  const sockets: WebSocket[] = [];

  const listen = async () => {
    server = createServer();
    bridge = attachDictationWs(server);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    return (server.address() as AddressInfo).port;
  };

  afterEach(async () => {
    for (const ws of sockets.splice(0)) ws.close();
    bridge?.close();
    await new Promise((resolve) => server?.close(resolve));
    resetDictationTicketsForTests();
  });

  const connect = (port: number, ticket: string) => {
    const ws = new WebSocket(`ws://localhost:${port}/api/v1/dictation/ws?ticket=${ticket}`);
    sockets.push(ws);
    const events: unknown[] = [];
    const done = new Promise<number>((resolve) => {
      ws.addEventListener("message", (e) => {
        const event = JSON.parse(String(e.data));
        events.push(event);
        if (event.type === "ready") {
          ws.send(new Int16Array([16384, -32768]).buffer);
          ws.send("finish");
        }
      });
      ws.addEventListener("close", (e) => resolve(e.code));
    });
    return { events, done };
  };

  it("streams PCM16 into the engine and answers with the transcript", async () => {
    const fake = fakeEngine();
    installAppForTests({ dictationEngine: fake.engine });
    const port = await listen();

    const { events, done } = connect(port, issueDictationTicket(1));

    expect(await done).toBe(1000);
    expect(fake.fed).toEqual([[0.5, -1]]);
    expect(events).toEqual([
      { type: "loading", message: "Downloading the speech model", progress: 40 },
      { type: "loading", message: "Loading the speech model", progress: 100 },
      { type: "ready", sampleRate: 16000 },
      { type: "text", committed: "hello", tentative: " world 1" },
      { type: "done", text: "Hello world." },
    ]);
    await vi.waitFor(() => expect(fake.closed).toBe(true));
  });

  const upgradeStatus = (port: number, ticket: string) =>
    new Promise<number>((resolve, reject) => {
      const req = request({
        port,
        path: `/api/v1/dictation/ws?ticket=${ticket}`,
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      req.on("error", reject);
      req.end();
    });

  it("refuses a socket with a valid ticket while Voice input is off", async () => {
    installAppForTests({ dictationEngine: fakeEngine().engine });
    const port = await listen();
    const ticket = issueDictationTicket(1);
    setFeature("voice", false);
    try {
      expect(await upgradeStatus(port, ticket)).toBe(409);
    } finally {
      setFeature("voice", true);
    }
  });

  it("refuses a socket without a valid ticket", async () => {
    installAppForTests({ dictationEngine: fakeEngine().engine });
    const port = await listen();

    const status = await new Promise<number>((resolve, reject) => {
      const req = request({
        port,
        path: "/api/v1/dictation/ws?ticket=not-a-ticket",
        headers: {
          Connection: "Upgrade",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      req.on("error", reject);
      req.end();
    });

    expect(status).toBe(401);
  });

  it("reports an engine failure to the client", async () => {
    installAppForTests({
      dictationEngine: {
        open: async () => {
          throw new Error("Could not download the speech model: HTTP 503");
        },
      },
    });
    const port = await listen();

    const { events, done } = connect(port, issueDictationTicket(1));

    expect(await done).toBe(1011);
    expect(events).toEqual([
      { type: "error", message: "Could not download the speech model: HTTP 503" },
    ]);
  });
});
