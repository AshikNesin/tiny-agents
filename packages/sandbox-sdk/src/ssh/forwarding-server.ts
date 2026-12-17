import { createServer, type Server, type Socket } from "node:net";
import type { Duplex } from "node:stream";
import { reportFailure } from "../failures";

export interface ForwardingAuth {
  header: string;
  token: string;
}

const HEADER_SCAN_LIMIT = 8192;
const FORBIDDEN = "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function offeredToken(head: string, header: string): string | undefined {
  const wanted = header.toLowerCase();
  for (const line of head.split("\r\n")) {
    const at = line.indexOf(":");
    if (at === -1 || line.slice(0, at).trim().toLowerCase() !== wanted) continue;
    return line.slice(at + 1).trim();
  }
  return undefined;
}

export function createForwardingServer(
  openChannel: () => Promise<Duplex>,
  auth?: ForwardingAuth,
): Server {
  const server = createServer();
  server.on("connection", (socket) => {
    socket.on("error", hungUp);
    const early: Buffer[] = [];
    const onData = (d: Buffer) => early.push(d);
    socket.on("data", onData);
    const admit = () => {
      openChannel()
        .then((channel) => {
          if (socket.destroyed) {
            channel.destroy();
            return;
          }
          socket.removeListener("data", onData);
          socket.removeListener("data", scan);
          for (const d of early) channel.write(d);
          socket.pipe(channel);
          channel.pipe(socket);
          const done = () => {
            socket.destroy();
            channel.destroy();
          };
          socket.on("close", done);
          channel.on("close", done);
          channel.on("error", done);
        })
        .catch((error: unknown) => {
          reportFailure("forwarding a local connection to the VM failed, dropping it", error);
          socket.destroy();
        });
    };
    const scan = () => {
      const head = Buffer.concat(early);
      const end = head.indexOf("\r\n\r\n");
      if (end === -1) {
        if (head.length > HEADER_SCAN_LIMIT) refuse(socket, onData, scan);
        return;
      }
      const offered = offeredToken(head.subarray(0, end).toString("latin1"), auth!.header);
      if (offered === undefined || !constantTimeEqual(offered, auth!.token)) {
        refuse(socket, onData, scan);
        return;
      }
      socket.removeListener("data", scan);
      admit();
    };
    if (!auth) {
      admit();
      return;
    }
    socket.on("data", scan);
    socket.once("close", () => socket.removeListener("data", scan));
  });
  return server;
}

function hungUp(): void {}

function refuse(socket: Socket, onData: (d: Buffer) => void, scan: () => void): void {
  socket.removeListener("data", onData);
  socket.removeListener("data", scan);
  socket.end(FORBIDDEN, () => socket.destroy());
}
