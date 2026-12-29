import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

export const FAKE_TOKEN = randomUUID();

function agentFrame(id: string, pcm: Buffer): Buffer {
  const head = Buffer.concat([Buffer.from([1, id.length]), Buffer.from(id, "latin1")]);
  const pad = Buffer.alloc(head.length % 2);
  return Buffer.concat([head, pad, pcm]);
}

export class FakePiSpeech {
  readonly heard: Buffer[] = [];
  readonly messages: Record<string, unknown>[] = [];
  readonly rooms: IncomingHttpHeaders[] = [];
  readonly samples: unknown[] = [];
  speechMs = 40;
  ready = true;
  token: string = FAKE_TOKEN;
  url = "";
  #server: Server | undefined;
  #sockets = new WebSocketServer({ noServer: true });
  #room: WebSocket | undefined;

  async listen(): Promise<this> {
    const server = createServer((req, res) => {
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.url === "/health") return json(200, { ok: true, server: "pi-speech", api: 1 });
      if (req.headers.authorization !== `Bearer ${this.token}`) {
        return json(401, { error: "unauthorized" });
      }
      if (req.url === "/voices") return json(200, { voices: [] });
      if (req.url === "/models") return json(200, { state: this.ready ? "ready" : "missing" });
      if (req.url === "/speak" && !this.ready) return json(500, { error: "failed" });
      if (req.url === "/speak") {
        let body = "";
        req.on("data", (chunk) => (body += String(chunk)));
        req.on("end", () => {
          this.samples.push(JSON.parse(body));
          res.writeHead(200, { "content-type": "audio/wav" });
          res.end("RIFF-sample");
        });
        return;
      }
      json(404, {});
    });
    server.on("upgrade", (req, socket, head) => {
      const refuse = (status: string, body: unknown) => {
        const text = JSON.stringify(body);
        socket.end(`HTTP/1.1 ${status}\r\nContent-Length: ${text.length}\r\n\r\n${text}`);
      };
      if (req.headers.authorization !== `Bearer ${this.token}`) {
        return refuse("401 Unauthorized", { error: "unauthorized" });
      }
      if (!this.ready) return refuse("503 Service Unavailable", { code: "not_ready" });
      this.#sockets.handleUpgrade(req, socket, head, (room) => {
        this.#room = room;
        this.rooms.push(req.headers);
        room.on("message", (data, isBinary) => this.#onMessage(data as Buffer, isBinary));
        this.send({ type: "welcome" });
      });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    this.#server = server;
    this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return this;
  }

  #onMessage(data: Buffer, isBinary: boolean): void {
    if (isBinary) {
      this.heard.push(data);
      return;
    }
    const message = JSON.parse(data.toString()) as Record<string, unknown>;
    this.messages.push(message);
    if (message.type !== "speak") return;
    const id = String(message.id);
    this.send({ type: "tts_start", id, sampleRate: 44_100 });
    this.#room?.send(agentFrame(id, Buffer.alloc(Math.round(44.1 * this.speechMs) * 2)));
    this.send({ type: "tts_done", id });
  }

  send(event: Record<string, unknown>): void {
    this.#room?.send(JSON.stringify(event));
  }

  hear(text: string, interim?: string): void {
    this.send({ type: "speech_start" });
    if (interim) this.send({ type: "interim", text: interim });
    this.send({ type: "speech_end" });
    this.send({ type: "final", text });
  }

  spoken(): string[] {
    return this.messages.filter((m) => m.type === "speak").map((m) => String(m.text));
  }

  cancels(): number {
    return this.messages.filter((m) => m.type === "cancel").length;
  }

  dropRoom(): void {
    this.#room?.terminate();
  }

  close(): void {
    this.#room?.terminate();
    this.#sockets.close();
    this.#server?.close();
  }
}
