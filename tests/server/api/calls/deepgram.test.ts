import { EventEmitter } from "node:events";
import { WebSocket } from "ws";
import { describe, expect, it } from "vite-plus/test";
import {
  buildSettingsMessage,
  createDeepgramVoiceLine,
  DEEPGRAM_DELEGATE_FUNCTION,
  type MediaSocket,
} from "../../../../apps/web/src/core-plugins/calls/server/deepgram";
import type {
  LineEvent,
  LineSignal,
  OpenVoiceLineInput,
} from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import { VoiceLineError } from "../../../../apps/web/src/core-plugins/calls/server/voice-line";

class FakeSocket extends EventEmitter implements MediaSocket {
  readyState: number = WebSocket.CONNECTING;
  readonly sent: { data: string; binary: boolean }[] = [];

  open(): void {
    this.readyState = WebSocket.OPEN;
    this.emit("open");
  }

  receiveText(payload: string): void {
    this.emit("message", Buffer.from(payload, "utf8"), false);
  }

  receiveBinary(chunk: Buffer): void {
    this.emit("message", chunk, true);
  }

  sentJson(): Record<string, unknown>[] {
    return this.sent
      .filter((entry) => !entry.binary)
      .map((entry) => JSON.parse(entry.data) as Record<string, unknown>);
  }

  send(data: string | Buffer, options?: { binary?: boolean }): void {
    this.sent.push({ data: data.toString("utf8"), binary: options?.binary ?? false });
  }

  close(): void {
    this.readyState = WebSocket.CLOSED;
    this.emit("close", 1000, Buffer.alloc(0));
  }
}

const INPUT: OpenVoiceLineInput = {
  persona: "You are Atlas, speaking aloud on a live voice call with the owner.",
  history: [
    { role: "user", text: "What's next?" },
    { role: "assistant", text: "Two tasks." },
  ],
  greeting: "Hi, it's Atlas. How can I help?",
  voice: "flux-kit-en",
  speechEagerness: "medium",
  thinkModel: "open_ai/gpt-6-luna",
  apiKey: "dg-secret-key-1234",
};

function harness(
  options: { keepAliveMs?: number; now?: () => number; sleepAfterMs?: number } = {},
) {
  const sockets: FakeSocket[] = [];
  const line = createDeepgramVoiceLine({
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      queueMicrotask(() => socket.open());
      return socket;
    },
    ...(options.keepAliveMs ? { keepAliveMs: options.keepAliveMs } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.sleepAfterMs ? { sleepAfterMs: options.sleepAfterMs } : {}),
  });
  return { sockets, line };
}

describe("Deepgram VoiceLine adapter", () => {
  it("waits for Welcome before sending Settings, reads opening speech verbatim, and maps events, commands and audio", async () => {
    const { sockets, line } = harness();
    const opened = line.open({ ...INPUT, openingSpeech: [{ text: "Task done." }] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const socket = sockets[0]!;
    expect(socket.sentJson()).toHaveLength(0);
    socket.receiveText('{"type":"Welcome","request_id":"req_7"}');
    expect(socket.sentJson()).toHaveLength(1);
    const settings = socket.sentJson()[0]!;
    expect(settings).toEqual(buildSettingsMessage(INPUT));
    expect(settings).toEqual({
      type: "Settings",
      audio: {
        input: { encoding: "linear16", sample_rate: 24_000 },
        output: { encoding: "linear16", sample_rate: 24_000, container: "none" },
      },
      agent: {
        context: {
          messages: [
            { type: "History", role: "user", content: "What's next?" },
            { type: "History", role: "assistant", content: "Two tasks." },
          ],
        },
        greeting: "Hi, it's Atlas. How can I help?",
        listen: {
          provider: {
            type: "deepgram",
            version: "v2",
            model: "flux-general-en",
            eot_threshold: 0.7,
            eager_eot_threshold: 0.5,
            eot_timeout_ms: 5_000,
          },
        },
        think: {
          provider: { type: "open_ai", model: "gpt-6-luna", reasoning_mode: "none" },
          prompt: INPUT.persona,
          functions: [
            {
              name: "delegate_to_bot",
              description: expect.stringContaining("Hand the owner's request"),
              parameters: {
                type: "object",
                properties: { request: { type: "string", description: expect.any(String) } },
                required: ["request"],
              },
              defer_until_eot: true,
            },
          ],
        },
        speak: { provider: { type: "deepgram", version: "v2", model: "flux-kit-en" } },
      },
    });

    socket.receiveText('{"type":"SettingsApplied"}');
    const open = await opened;
    expect(open.transport).toBe("ws");
    expect(open.answer).toBe("");
    expect(open.sessionId).toBe("req_7");
    expect(socket.sentJson().slice(1)).toEqual([
      { type: "InjectAgentMessage", message: "Task done.", behavior: "queue" },
    ]);

    const events: LineEvent[] = [];
    open.onEvent((event) => events.push(event));
    socket.receiveText('{"type":"ConversationText","role":"user","content":"Add a task"}');
    socket.receiveText('{"type":"ConversationText","role":"assistant","content":"Let me check."}');
    socket.receiveText(
      JSON.stringify({
        type: "FunctionCallRequest",
        functions: [
          {
            id: "fc_1",
            name: DEEPGRAM_DELEGATE_FUNCTION,
            arguments: '{"request":"Add a task"}',
            client_side: true,
          },
          { id: "fc_2", name: "nope", arguments: "{}", client_side: true },
        ],
      }),
    );
    expect(events).toEqual([
      expect.objectContaining({ type: "heard", delta: "Add a task" }),
      expect.objectContaining({ type: "said", delta: "Let me check." }),
      expect.objectContaining({ type: "needsWork", delegationId: "fc_1" }),
      expect.objectContaining({ type: "error", code: "NON_EXISTENT_FUNCTION_CALLED" }),
    ]);
    expect(socket.sentJson().slice(2)).toEqual([
      {
        type: "FunctionCallResponse",
        id: "fc_1",
        name: DEEPGRAM_DELEGATE_FUNCTION,
        content: expect.stringContaining("Delegated"),
      },
      {
        type: "FunctionCallResponse",
        id: "fc_2",
        name: "nope",
        content: "That function does not exist.",
      },
    ]);

    open.say("Your task is created.", "fc_1");
    open.say("Second result.");
    expect(socket.sentJson().at(-2)).toEqual({
      type: "InjectAgentMessage",
      message: "Your task is created.",
      behavior: "queue",
    });
    socket.receiveText('{"type":"InjectionRefused"}');
    expect(open.undelivered()).toEqual([
      { text: "Task done." },
      { text: "Your task is created.", about: "fc_1" },
      { text: "Second result." },
    ]);
    socket.receiveText('{"type":"AgentAudioDone"}');
    expect(open.undelivered()).toEqual([]);

    open.note("Working: reading the calendar.");
    open.direct("Speak the pending result first.");
    expect(socket.sentJson().slice(-2)).toEqual([
      {
        type: "UpdatePrompt",
        prompt:
          "[Background update. Later updates replace this one.] Working: reading the calendar.",
      },
      { type: "UpdatePrompt", prompt: "Speak the pending result first." },
    ]);

    const audio: Buffer[] = [];
    const signals: LineSignal[] = [];
    open.media!.onAudio((chunk) => audio.push(chunk));
    open.media!.onSignal((signal) => signals.push(signal));
    open.media!.sendAudio(new Uint8Array([1, 0, 255, 127]));
    expect(socket.sent.at(-1)).toEqual({
      data: Buffer.from([1, 0, 255, 127]).toString("utf8"),
      binary: true,
    });
    socket.receiveBinary(Buffer.from([0, 1]));
    socket.receiveText('{"type":"UserStartedSpeaking"}');
    socket.receiveText('{"type":"AgentAudioDone"}');
    expect(audio).toEqual([Buffer.from([0, 1])]);
    expect(signals).toEqual(["userStartedSpeaking", "agentAudioDone"]);

    socket.receiveText(
      JSON.stringify({
        type: "Warning",
        code: "THINK_REQUEST_FAILED",
        description: "OpenAI returned 400: unsupported parameter",
      }),
    );
    socket.receiveText(
      JSON.stringify({
        type: "Error",
        code: "FAILED_TO_THINK",
        description: "Failed to think. Please check your agent.think settings.",
      }),
    );
    expect(events.at(-1)).toEqual({
      type: "error",
      eventId: expect.any(String),
      code: "FAILED_TO_THINK",
      message:
        "Failed to think. Please check your agent.think settings. (OpenAI returned 400: unsupported parameter)",
    });

    socket.receiveText(
      JSON.stringify({
        type: "Error",
        code: "MAXIMUM_SESSION_LENGTH_REACHED",
        description: "The session hit the 2 hour limit dg-secret-key-1234",
      }),
    );
    expect(events.at(-1)).toEqual({
      type: "error",
      eventId: expect.any(String),
      code: "MAXIMUM_SESSION_LENGTH_REACHED",
      message: "The session hit the 2 hour limit [redacted]",
    });

    socket.close();
    expect(events.at(-1)).toEqual({ type: "closed", reason: "code_1000" });
  });

  it("disables reasoning on OpenAI reasoning presets when function tools are attached, and omits it on non-reasoning presets", () => {
    const providerFor = (thinkModel: string) =>
      (
        buildSettingsMessage({ ...INPUT, thinkModel }).agent as {
          think: { provider: Record<string, unknown>; functions: unknown[] };
        }
      ).think;

    for (const model of ["open_ai/gpt-6-luna", "open_ai/gpt-5.4-mini"]) {
      const think = providerFor(model);
      expect(think.functions.length).toBeGreaterThan(0);
      expect(think.provider).toMatchObject({ type: "open_ai", reasoning_mode: "none" });
    }

    const nonReasoning = providerFor("open_ai/gpt-4.1-mini");
    expect(nonReasoning.provider).toEqual({ type: "open_ai", model: "gpt-4.1-mini" });
    expect(nonReasoning.provider).not.toHaveProperty("reasoning_mode");
  });

  it("maps speech eagerness to Flux end-of-turn thresholds", () => {
    const listen = (eagerness: "low" | "medium" | "high") =>
      (
        buildSettingsMessage({ ...INPUT, speechEagerness: eagerness }).agent as {
          listen: { provider: Record<string, unknown> };
        }
      ).listen.provider;
    expect(listen("low")).toMatchObject({ eot_threshold: 0.85, eager_eot_threshold: 0.7 });
    expect(listen("medium")).toMatchObject({ eot_threshold: 0.7, eager_eot_threshold: 0.5 });
    expect(listen("high")).toMatchObject({
      eot_threshold: 0.55,
      eager_eot_threshold: 0.35,
      eot_timeout_ms: 2_500,
    });
  });

  it("refuses a rejected key before any audio flows", async () => {
    const { sockets, line } = harness();
    const opened = line.open(INPUT);
    const failure = opened.then(
      () => undefined,
      (error: unknown) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    const socket = sockets[0]!;
    socket.emit("unexpected-response", 401);
    const error = await failure;
    expect(error).toBeInstanceOf(VoiceLineError);
    expect(error).toMatchObject({ code: "ACCOUNT_LOCKED", status: 409 });
    expect(socket.readyState).toBe(WebSocket.CLOSED);
  });

  it("fails immediately when Deepgram returns an Error before SettingsApplied and omits empty history context", async () => {
    expect(buildSettingsMessage({ ...INPUT, history: [] }).agent).not.toHaveProperty("context");
    const { sockets, line } = harness();
    const opened = line.open(INPUT);
    const failure = opened.then(
      () => undefined,
      (error: unknown) => error,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    const socket = sockets[0]!;
    socket.receiveText('{"type":"Welcome","request_id":"req_bad"}');
    socket.receiveText(
      JSON.stringify({
        type: "Error",
        code: "INVALID_SETTINGS",
        description: "Unsupported model for dg-secret-key-1234",
      }),
    );
    const error = await failure;
    expect(error).toBeInstanceOf(VoiceLineError);
    expect(error).toMatchObject({
      code: "DEEPGRAM_ERROR",
      message: "Unsupported model for [redacted]",
      status: 502,
    });
    expect(socket.readyState).toBe(WebSocket.CLOSED);
  });

  it("closes the socket after quiet so standby is not billed, then says nothing until reopened", async () => {
    const { sockets, line } = harness({ sleepAfterMs: 15 });
    const opened = line.open(INPUT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const socket = sockets[0]!;
    socket.receiveText('{"type":"Welcome","request_id":"req_quiet"}');
    socket.receiveText('{"type":"SettingsApplied"}');
    const open = await opened;
    const events: LineEvent[] = [];
    open.onEvent((event) => events.push(event));

    socket.receiveText('{"type":"UserStartedSpeaking"}');
    await new Promise((resolve) => setTimeout(resolve, 10));
    socket.receiveText('{"type":"ConversationText","role":"user","content":"Still here"}');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(events.map((e) => e.type)).toEqual(["heard"]);

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(events.at(-1)).toEqual({ type: "asleep", eventId: expect.any(String) });
    expect(socket.readyState).toBe(WebSocket.CLOSED);

    const sentBefore = socket.sent.length;
    open.say("Queued for the wake");
    expect(socket.sent).toHaveLength(sentBefore);
    expect(open.undelivered()).toEqual([{ text: "Queued for the wake" }]);
    await open.close();
    expect(events.map((e) => e.type)).toEqual(["heard", "asleep"]);
  });

  it("never sleeps while the server holds the line awake, and sleeps again once released", async () => {
    const { sockets, line } = harness({ sleepAfterMs: 15 });
    const opened = line.open(INPUT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    sockets[0]!.receiveText('{"type":"Welcome","request_id":"req_hold"}');
    sockets[0]!.receiveText('{"type":"SettingsApplied"}');
    const open = await opened;
    const events: LineEvent[] = [];
    open.onEvent((event) => events.push(event));

    open.keepAwake?.(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).toEqual([]);
    expect(sockets[0]!.readyState).toBe(WebSocket.OPEN);

    open.keepAwake?.(false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events.map((e) => e.type)).toEqual(["asleep"]);
    await open.close();
  });

  it("a presence check alone does not keep the line awake", async () => {
    const { sockets, line } = harness({ sleepAfterMs: 15 });
    const opened = line.open(INPUT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    sockets[0]!.receiveText('{"type":"Welcome","request_id":"req_pres"}');
    sockets[0]!.receiveText('{"type":"SettingsApplied"}');
    const open = await opened;
    const events: LineEvent[] = [];
    open.onEvent((event) => events.push(event));
    await new Promise((resolve) => setTimeout(resolve, 5));
    sockets[0]!.receiveText(
      '{"type":"ConversationText","role":"assistant","content":"Are you still there?","conversational_behavior":"presence_check"}',
    );
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(events.map((e) => e.type)).toEqual(["said", "asleep"]);
  });

  it("sends KeepAlive while no audio is streaming, and none right after audio", async () => {
    let clock = 1_000_000;
    const { sockets, line } = harness({ keepAliveMs: 5, now: () => clock });
    const opened = line.open(INPUT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    sockets[0]!.receiveText('{"type":"Welcome","request_id":"req_ka"}');
    sockets[0]!.receiveText('{"type":"SettingsApplied"}');
    const open = await opened;
    const keepAlives = () => sockets[0]!.sentJson().filter((m) => m.type === "KeepAlive").length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(keepAlives()).toBe(0);
    clock += 10;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(keepAlives()).toBeGreaterThan(0);
    const before = keepAlives();
    clock += 10;
    open.media!.sendAudio(new Uint8Array([0, 0]));
    await new Promise((resolve) => setTimeout(resolve, 8));
    expect(keepAlives()).toBe(before);
    await open.close();
  });

  it("connects to the documented converse endpoint with the key as a token header", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const socket = new FakeSocket();
    const line = createDeepgramVoiceLine({
      createSocket: (url, headers) => {
        seen.push({ url, headers });
        queueMicrotask(() => socket.open());
        return socket;
      },
    });
    const opened = line.open(INPUT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([
      {
        url: "wss://agent.deepgram.com/v1/agent/converse",
        headers: { Authorization: "Token dg-secret-key-1234" },
      },
    ]);
    socket.receiveText('{"type":"Welcome","request_id":"req_ep"}');
    socket.receiveText('{"type":"SettingsApplied"}');
    await (await opened).close();
  });
});
