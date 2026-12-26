import { EventEmitter } from "node:events";
import { describe, expect, it } from "vite-plus/test";
import { WebSocket } from "ws";
import {
  createGptLiveVoiceLine,
  GPT_LIVE_MODEL,
  type GptLiveOptions,
  type LiveSocket,
} from "../../../../apps/web/src/core-plugins/calls/server/gpt-live";
import {
  VoiceLineError,
  type LineEvent,
} from "../../../../apps/web/src/core-plugins/calls/server/voice-line";

class FakeSocket extends EventEmitter implements LiveSocket {
  readyState: number = WebSocket.CONNECTING;
  readonly sent: string[] = [];
  closed = false;

  open(): void {
    this.readyState = WebSocket.OPEN;
    this.emit("open");
  }

  receive(payload: string): void {
    this.emit("message", Buffer.from(payload, "utf8"));
  }

  send(data: string): void {
    this.sent.push(data);
    if (data.includes('"session.close"')) {
      queueMicrotask(() =>
        this.receive('{"type":"session.closed","event_id":"ev_end","reason":"close_requested"}'),
      );
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.readyState = WebSocket.CLOSED;
    this.emit("close", 1000, Buffer.alloc(0));
  }
}

function fakeResponse(status: number, body: unknown): Response {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Response(text, {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("GPT-Live VoiceLine adapter", () => {
  it("creates a WebRTC live session, attaches the sideband, drops audio mirrors, and maps events/commands", async () => {
    const requests: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const sockets: { url: string; headers: Record<string, string>; socket: FakeSocket }[] = [];

    const send: NonNullable<GptLiveOptions["send"]> = async (url, _addresses, init) => {
      requests.push({
        url: url.href,
        headers: new Headers(init.headers),
        body: JSON.parse(String(init.body)) as Record<string, unknown>,
      });
      return fakeResponse(201, {
        session: { id: "sess_live_123" },
        transport: { type: "webrtc", sdp: "v=0\r\nanswer-sdp" },
      });
    };

    const voiceLine = createGptLiveVoiceLine({
      send,
      createSocket: (url, headers) => {
        const socket = new FakeSocket();
        sockets.push({ url, headers, socket });
        queueMicrotask(() => socket.open());
        return socket;
      },
    });

    const line = await voiceLine.open({
      offer: "v=0\r\noffer-sdp",
      persona: "You are Atlas.",
      history: [
        { role: "user", text: "Hi Atlas" },
        { role: "assistant", text: "Hello!" },
      ],
      voice: "marin",
      speechEagerness: "low",
      apiKey: "sk-test-secret-key-9999",
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe("https://api.openai.com/v1/live/sessions");
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer sk-test-secret-key-9999");
    expect(requests[0]?.body).toEqual({
      session: {
        model: GPT_LIVE_MODEL,
        instructions: "You are Atlas.",
        delegation: { type: "client" },
        audio: { output: { voice: "marin" } },
        speech_eagerness: "low",
        wake_policy: { type: "speech" },
        idle_timeout_s: 20,
        input: [
          {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "Hi Atlas" }],
          },
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: "Hello!" }],
          },
        ],
        client: {
          data_channel: {
            allowed_client_events: ["session.close"],
            allowed_server_events: [
              { type: "session.started" },
              { type: "session.paused" },
              { type: "session.resumed" },
              { type: "session.input_transcript.delta" },
              { type: "session.output_transcript.delta" },
              { type: "session.closed" },
              { type: "error" },
            ],
          },
        },
      },
      transport: {
        type: "webrtc",
        sdp: "v=0\r\noffer-sdp",
      },
    });

    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.url).toBe("wss://api.openai.com/v1/live/sessions/sess_live_123/attach");
    expect(sockets[0]?.headers.Authorization).toBe("Bearer sk-test-secret-key-9999");
    expect(sockets[0]?.socket.sent).toEqual([]);
    expect(line.sessionId).toBe("sess_live_123");
    expect(line.answer).toBe("v=0\r\nanswer-sdp");

    const events: LineEvent[] = [];
    line.onEvent((event) => events.push(event));

    const sock = sockets[0]!.socket;
    sock.receive('{"type":"session.input_audio.append","audio":"AAAA"}');
    sock.receive('{"type":"session.output_audio.delta","delta":"BBBB"}');
    sock.receive(
      JSON.stringify({
        type: "session.input_transcript.delta",
        event_id: "ev_1",
        delta: "Check my calendar",
        start_ms: 100,
        end_ms: 900,
      }),
    );
    sock.receive(
      JSON.stringify({
        type: "session.delegation.created",
        event_id: "ev_2",
        offset_ms: 950,
        delegation: { id: "del_7", target: "client" },
      }),
    );
    sock.receive(
      JSON.stringify({
        type: "session.usage.updated",
        event_id: "ev_3",
        usage: { seconds: 62 },
      }),
    );

    expect(events).toEqual([
      { type: "heard", eventId: "ev_1", delta: "Check my calendar", startMs: 100, endMs: 900 },
      { type: "needsWork", eventId: "ev_2", delegationId: "del_7", offsetMs: 950 },
      { type: "usage", eventId: "ev_3", seconds: 62 },
    ]);

    line.say("You have two meetings.", "del_7");
    line.note("Working: Calendar.", "del_7");
    line.direct("Stay brief.");
    await line.close();

    const sent = sock.sent.map((raw) => JSON.parse(raw) as Record<string, unknown>);
    expect(sent).toEqual([
      {
        type: "session.commentary.append",
        event_id: expect.any(String),
        delegation_id: "del_7",
        content: "You have two meetings.",
      },
      {
        type: "session.thinking.append",
        event_id: expect.any(String),
        delegation_id: "del_7",
        content: "Working: Calendar.",
      },
      {
        type: "session.instructions.append",
        event_id: expect.any(String),
        delegation_id: null,
        content: "Stay brief.",
      },
      {
        type: "session.close",
        event_id: expect.any(String),
      },
    ]);
  });

  it("maps 401, 402/quota and 429 errors cleanly without ever leaking the API key", async () => {
    const secretKey = "sk-live-super-secret-value-42";
    const callWith = async (status: number, body: unknown) => {
      const voiceLine = createGptLiveVoiceLine({
        send: async () => fakeResponse(status, body),
      });
      try {
        await voiceLine.open({
          offer: "v=0",
          persona: "Hi",
          history: [],
          voice: "marin",
          speechEagerness: "medium",
          apiKey: secretKey,
        });
        throw new Error("expected failure");
      } catch (error) {
        return error as VoiceLineError;
      }
    };

    const unauth = await callWith(401, {
      error: { message: `Invalid key ${secretKey}` },
    });
    expect(unauth).toBeInstanceOf(VoiceLineError);
    expect(unauth.code).toBe("ACCOUNT_LOCKED");
    expect(unauth.message).not.toContain(secretKey);

    const quota = await callWith(429, {
      error: { code: "insufficient_quota", message: "You exceeded your current quota" },
    });
    expect(quota.code).toBe("NO_CREDIT");

    const rate = await callWith(429, {
      error: { code: "rate_limit_exceeded", message: "Too many requests" },
    });
    expect(rate.code).toBe("RATE_LIMITED");

    const serverErr = await callWith(500, {
      error: { message: `Failed with ${secretKey}` },
    });
    expect(serverErr.code).toBe("OPENAI_ERROR");
    expect(serverErr.message).not.toContain(secretKey);
  });

  it("maps session.paused/resumed, sends openingDirective as developer message, and tracks commentary delivery", async () => {
    const requests: Record<string, unknown>[] = [];
    const sockets: FakeSocket[] = [];
    const voiceLine = createGptLiveVoiceLine({
      send: async (_url, _addresses, init) => {
        requests.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return fakeResponse(201, {
          session: { id: "sess_live_456" },
          transport: { type: "webrtc", sdp: "v=0\r\nanswer" },
        });
      },
      createSocket: () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        queueMicrotask(() => socket.open());
        return socket;
      },
    });

    const line = await voiceLine.open({
      offer: "v=0\r\noffer",
      persona: "You are Atlas.",
      history: [{ role: "user", text: "Earlier line" }],
      openingDirective: "Speak this result now without greeting.",
      voice: "marin",
      speechEagerness: "medium",
      apiKey: "sk-test-key",
    });

    const body = requests[0] as { session: { input: unknown[] } };
    expect(body.session.input).toEqual([
      { type: "message", role: "user", content: [{ type: "input_text", text: "Earlier line" }] },
      {
        type: "message",
        role: "developer",
        content: [{ type: "input_text", text: "Speak this result now without greeting." }],
      },
    ]);

    const events: LineEvent[] = [];
    line.onEvent((event) => events.push(event));
    const sock = sockets[0]!;

    sock.receive('{"type":"session.paused","event_id":"p1"}');
    sock.receive('{"type":"session.resumed","event_id":"r1"}');
    expect(events).toEqual([
      { type: "asleep", eventId: "p1" },
      { type: "awake", eventId: "r1" },
    ]);

    line.say("First delivered answer.", "del_1");
    line.say("Second incomplete answer.", "del_2");
    line.say("Third pending answer.", "del_3");
    const sent = sock.sent.map((raw) => JSON.parse(raw) as { event_id: string });
    const [firstId, secondId] = sent.map((entry) => entry.event_id);

    sock.receive(
      JSON.stringify({
        type: "session.commentary.appended",
        event_id: "ack_1",
        client_event_id: firstId,
      }),
    );
    sock.receive(
      JSON.stringify({
        type: "error",
        event_id: "err_2",
        client_event_id: secondId,
        error: { code: "context_injection_incomplete", message: "Append not delivered" },
      }),
    );

    expect(line.undelivered()).toEqual([
      { text: "Second incomplete answer.", about: "del_2" },
      { text: "Third pending answer.", about: "del_3" },
    ]);

    await line.close();
    expect(line.undelivered()).toEqual([
      { text: "Second incomplete answer.", about: "del_2" },
      { text: "Third pending answer.", about: "del_3" },
    ]);
  });
});
