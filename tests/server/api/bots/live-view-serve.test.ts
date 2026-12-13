import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { WebSocket, WebSocketServer } from "ws";
import {
  serveLiveView,
  type ServeLiveViewOptions,
} from "../../../../packages/live-view/src/server/index";

const b = (...bytes: number[]) => Buffer.from(bytes);
const HANDSHAKE = Buffer.concat([Buffer.from("RFB 003.008\n"), b(1), b(1)]);
const updateRequest = b(3, 1, 0, 0, 0, 0, 4, 0, 3, 0);
const key = b(4, 1, 0, 0, 0, 0, 0, 0x61);

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function served(openStream: () => Promise<PassThrough>, options: ServeLiveViewOptions) {
  const http = createServer();
  const wss = new WebSocketServer({ server: http });
  const done: Promise<void>[] = [];
  wss.on("connection", (ws) => done.push(serveLiveView(ws, { openStream }, options)));
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise((resolve) => http.close(resolve)));
  cleanups.push(() => wss.close());
  const client = new WebSocket(`ws://127.0.0.1:${(http.address() as AddressInfo).port}`);
  cleanups.push(() => client.terminate());
  return { client, done };
}

function collect(stream: PassThrough): Buffer[] {
  const seen: Buffer[] = [];
  stream.on("data", (chunk: Buffer) => seen.push(chunk));
  return seen;
}

describe("serveLiveView", () => {
  it("sends the display's bytes to the viewer and passes input through when allowed", async () => {
    const toVm = new PassThrough();
    const display = new PassThrough();
    const written = collect(toVm);
    let inputs = 0;
    const stream = Object.assign(display, { write: toVm.write.bind(toVm) }) as PassThrough;
    const { client } = await served(async () => stream, {
      input: "allowed",
      onInput: () => (inputs += 1),
    });
    await once(client, "open");

    const message = once(client, "message");
    display.push(Buffer.from("RFB 003.008\n"));
    const [first] = await message;
    expect(Buffer.from(first as Buffer).toString("latin1")).toBe("RFB 003.008\n");

    client.send(Buffer.concat([HANDSHAKE, key, updateRequest]));
    await expect
      .poll(() => Buffer.concat(written))
      .toEqual(Buffer.concat([HANDSHAKE, key, updateRequest]));
    expect(inputs).toBe(1);
  });

  it("drops keys and pointer events in view-only mode", async () => {
    const toVm = new PassThrough();
    const written = collect(toVm);
    const stream = Object.assign(new PassThrough(), {
      write: toVm.write.bind(toVm),
    }) as PassThrough;
    const { client } = await served(async () => stream, { input: "view-only" });
    await once(client, "open");

    client.send(Buffer.concat([HANDSHAKE, key, updateRequest]));
    await expect
      .poll(() => Buffer.concat(written))
      .toEqual(Buffer.concat([HANDSHAKE, updateRequest]));
  });

  it("closes the viewer with 1011 when the display can't be reached", async () => {
    const errors: unknown[] = [];
    const { client } = await served(
      async () => {
        throw new Error("no route to the VM");
      },
      { input: "allowed", label: "browser", onOpenError: (error) => errors.push(error) },
    );
    const [code, reason] = await once(client, "close");
    expect(code).toBe(1011);
    expect(String(reason)).toBe("Could not reach the browser display");
    expect(errors).toHaveLength(1);
  });
});
