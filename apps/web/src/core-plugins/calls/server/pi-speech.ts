import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { WebSocket, type RawData } from "ws";
import { z } from "zod";
import { errorText, parseJson } from "@tiny-agents/std";
import { secretRedactor } from "@tiny-agents/agent";
import { logger } from "@groot/core/logger";
import { VOICE_RELAY_SAMPLE_RATE, type SpeechEagerness } from "../contract";
import { hasRealWords, isHushCommand, isSurelyOwner, withoutEcho } from "./calls.turns";
import { createPcmResampler, type PcmResampler } from "./pcm-resampler";
import {
  VoiceLineError,
  type LineEvent,
  type LineSignal,
  type OpenLine,
  type OpenVoiceLineInput,
  type PendingSpeech,
  type VoiceLine,
} from "./voice-line";

const MIC_SAMPLE_RATE = 16_000;
const AGENT_AUDIO_KIND = 1;
const CONNECT_TIMEOUT_MS = 10_000;
const LOST_TRANSCRIPT_MS = 5_000;
const SPEECH_DETECT_LAG_MS = 250;
const PLAYBACK_LAG_MS = 300;
const PAUSE_BETWEEN_LINES_MS = 200;
const REMEMBERED_LINES = 8;

const PAUSE_SECONDS: Readonly<Record<SpeechEagerness, number>> = {
  low: 1.3,
  medium: 0.8,
  high: 0.5,
};

const roomEventSchema = z.looseObject({
  type: z.string(),
  id: z.string().optional(),
  text: z.string().optional(),
  code: z.string().optional(),
  message: z.string().optional(),
  sampleRate: z.number().int().min(8_000).max(192_000).optional(),
});

const refusalSchema = z.looseObject({ code: z.string() });

interface SpokenEntry {
  readonly id: string;
  readonly text: string;
  readonly about: string | undefined;
  asked: boolean;
  resampler: PcmResampler | null;
  startMs: number | null;
}

interface Utterance {
  readonly startMs: number;
  endMs: number | null;
  overlapsBot: boolean;
  cutIn: boolean;
}

export interface PiSpeechOptions {
  connectTimeoutMs?: number;
  now?: () => number;
}

function parseRoomAudio(frame: Buffer): { id: string; pcm: Buffer } | null {
  if (frame.length < 2 || frame[0] !== AGENT_AUDIO_KIND) return null;
  const idEnd = 2 + frame[1]!;
  const start = idEnd + (idEnd % 2);
  if (frame.length < start) return null;
  return { id: frame.toString("latin1", 2, idEnd), pcm: frame.subarray(start) };
}

function rawToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

async function refusalCode(response: IncomingMessage): Promise<string | null> {
  let body = "";
  try {
    for await (const chunk of response) {
      body += String(chunk);
      if (body.length > 4_096) break;
    }
    return parseJson("pi-speech refusal", body, refusalSchema).code;
  } catch {
    return null;
  }
}

async function refusedLine(response: IncomingMessage): Promise<VoiceLineError> {
  const status = response.statusCode ?? 0;
  if (status === 401 || status === 403) {
    response.resume();
    return new VoiceLineError(
      "ACCOUNT_LOCKED",
      "pi-speech rejected the saved token. Save the server again in Settings → Features.",
      409,
    );
  }
  const code = await refusalCode(response);
  if (code === "not_ready") {
    return new VoiceLineError(
      "PI_SPEECH_ERROR",
      "pi-speech has no speech models yet. Start it with --download and call again once they are there.",
    );
  }
  if (code === "room_full" || code === "too_many_rooms") {
    return new VoiceLineError("PI_SPEECH_ERROR", "pi-speech is serving too many calls right now.");
  }
  return new VoiceLineError("PI_SPEECH_ERROR", `pi-speech refused the call (HTTP ${status}).`);
}

export function createPiSpeechVoiceLine(options: PiSpeechOptions = {}): VoiceLine {
  const now = options.now ?? (() => performance.now());
  return {
    async open(input: OpenVoiceLineInput): Promise<OpenLine> {
      if (!input.serverUrl) {
        throw new VoiceLineError("NO_ACCOUNT", "No pi-speech server is set up.", 409);
      }
      const socket = await connectRoom(
        input,
        input.serverUrl,
        options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS,
      );
      return new PiSpeechLine(socket, input, now);
    },
  };
}

function connectRoom(
  input: OpenVoiceLineInput,
  serverUrl: string,
  timeoutMs: number,
): Promise<WebSocket> {
  const url = `${serverUrl.replace(/^http/, "ws")}/room?silence=${PAUSE_SECONDS[input.speechEagerness]}`;
  const socket = new WebSocket(url, {
    perMessageDeflate: false,
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      "X-Room": `p2-tiny-agents-${randomUUID()}`,
      "X-Participant-Id": "owner",
      "X-Participant-Name": "owner",
      "X-Participant-Role": "owner",
    },
  });
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: VoiceLineError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.terminate();
      reject(error);
    };
    const timer = setTimeout(
      () => fail(new VoiceLineError("PI_SPEECH_ERROR", "pi-speech did not answer in time.")),
      timeoutMs,
    );
    socket.once("open", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("unexpected-response", (_request, response) => {
      void refusedLine(response).then(fail);
    });
    socket.on("error", (error) => {
      fail(
        new VoiceLineError(
          "PI_SPEECH_ERROR",
          `Could not reach pi-speech: ${secretRedactor.scrub(errorText(error)).slice(0, 200)}`,
        ),
      );
    });
  });
}

class PiSpeechLine implements OpenLine {
  readonly sessionId = randomUUID();
  readonly answer = "";
  readonly transport = "ws" as const;
  readonly readsVerbatim = true;
  readonly media = {
    sendAudio: (chunk: Uint8Array) => {
      if (this.#socket.readyState !== WebSocket.OPEN) return;
      const pcm = this.#mic.push(chunk);
      if (pcm.length > 0) this.#socket.send(pcm, { binary: true });
    },
    onAudio: (listener: (chunk: Buffer) => void) => {
      this.#audioListeners.add(listener);
      this.#askForSpeech();
      return () => void this.#audioListeners.delete(listener);
    },
    onSignal: (listener: (signal: LineSignal) => void) => {
      this.#signalListeners.add(listener);
      return () => void this.#signalListeners.delete(listener);
    },
  };

  readonly #socket: WebSocket;
  readonly #now: () => number;
  readonly #openedAt: number;
  readonly #mic = createPcmResampler(VOICE_RELAY_SAMPLE_RATE, MIC_SAMPLE_RATE);
  readonly #listeners = new Set<(event: LineEvent) => void>();
  readonly #audioListeners = new Set<(chunk: Buffer) => void>();
  readonly #signalListeners = new Set<(signal: LineSignal) => void>();
  readonly #timers = new Set<ReturnType<typeof setTimeout>>();
  readonly #playbackTimers = new Set<ReturnType<typeof setTimeout>>();
  readonly #utterances: Utterance[] = [];
  readonly #recentlySaid: string[] = [];
  #speech: SpokenEntry[] = [];
  #playsUntilMs = 0;
  #wordsWaiting = false;
  #closed = false;

  constructor(socket: WebSocket, input: OpenVoiceLineInput, now: () => number) {
    this.#socket = socket;
    this.#now = now;
    this.#openedAt = now();
    socket.on("message", (data, isBinary) => {
      if (isBinary) this.#onAudio(rawToBuffer(data));
      else this.#onMessage(rawToBuffer(data).toString("utf8"));
    });
    socket.on("close", (code, reason) => {
      const hungUp = this.#closed;
      this.#stop();
      if (hungUp) return;
      this.#emit({ type: "closed", reason: reason.toString("utf8") || `code_${code}` });
    });
    this.#send({ type: "config", voice: input.voice, speed: input.speechSpeed ?? 1 });
    if (input.greeting?.trim()) this.say(input.greeting.trim());
    for (const item of input.openingSpeech ?? []) this.say(item.text, item.about);
  }

  onEvent(listener: (event: LineEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  say(text: string, about?: string): void {
    if (this.#closed) return;
    this.#speech.push({
      id: randomUUID(),
      text,
      about,
      asked: false,
      resampler: null,
      startMs: null,
    });
    this.#askForSpeech();
  }

  note(): void {}

  direct(): void {}

  undelivered(): readonly PendingSpeech[] {
    return this.#speech.map(({ text, about }) => ({ text, ...(about ? { about } : {}) }));
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#stop();
    this.#socket.close(1000, "owner_hangup");
  }

  #stop(): void {
    this.#closed = true;
    for (const timer of [...this.#timers, ...this.#playbackTimers]) clearTimeout(timer);
    this.#timers.clear();
    this.#playbackTimers.clear();
  }

  #clock(): number {
    return this.#now() - this.#openedAt;
  }

  #emit(event: LineEvent): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(event);
      } catch (error) {
        logger.warn({ error, sessionId: this.sessionId }, "pi-speech event listener failed");
      }
    }
  }

  #signal(name: LineSignal): void {
    for (const listener of [...this.#signalListeners]) listener(name);
  }

  #send(payload: Record<string, unknown>): void {
    if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(payload));
  }

  #after(timers: Set<ReturnType<typeof setTimeout>>, ms: number, run: () => void): void {
    const timer = setTimeout(
      () => {
        timers.delete(timer);
        run();
      },
      Math.max(0, ms),
    );
    timer.unref?.();
    timers.add(timer);
  }

  #ownerHasTheFloor(): boolean {
    return this.#utterances.some((utterance) => !utterance.overlapsBot || utterance.cutIn);
  }

  #askForSpeech(): void {
    if (this.#closed || this.#audioListeners.size === 0 || this.#ownerHasTheFloor()) return;
    for (const entry of this.#speech) {
      if (entry.asked) continue;
      entry.asked = true;
      this.#send({ type: "speak", id: entry.id, text: entry.text });
    }
  }

  #onMessage(raw: string): void {
    if (this.#closed) return;
    let event: z.infer<typeof roomEventSchema>;
    try {
      event = parseJson("pi-speech event", raw, roomEventSchema);
    } catch {
      return;
    }
    switch (event.type) {
      case "speech_start":
        this.#onSpeechStart();
        return;
      case "interim":
        this.#onInterim(event.text ?? "");
        return;
      case "speech_end":
        this.#onSpeechEnd();
        return;
      case "final":
        this.#onFinal(this.#utterances[0], event.text ?? "");
        return;
      case "tts_start": {
        const entry = this.#speech.find((candidate) => candidate.id === event.id);
        if (entry && event.sampleRate) {
          entry.resampler = createPcmResampler(event.sampleRate, VOICE_RELAY_SAMPLE_RATE);
        }
        return;
      }
      case "tts_done":
        this.#onSpeechMade(event.id);
        return;
      case "tts_error":
      case "error":
        this.#onRefused(event);
        return;
      default:
        return;
    }
  }

  #onAudio(frame: Buffer): void {
    if (this.#closed) return;
    const audio = parseRoomAudio(frame);
    const entry = audio && this.#speech.find((candidate) => candidate.id === audio.id);
    if (!audio || !entry?.resampler) return;
    if (entry.startMs === null) {
      if (this.#playsUntilMs > this.#clock()) this.#play(silence(PAUSE_BETWEEN_LINES_MS));
      entry.startMs = Math.max(this.#clock(), this.#playsUntilMs);
      this.#after(this.#playbackTimers, entry.startMs - this.#clock(), () => {
        this.#remember(entry.text);
        this.#signal("agentStartedSpeaking");
        this.#emit({
          type: "said",
          eventId: randomUUID(),
          delta: entry.text,
          complete: true,
          line: entry.text,
        });
      });
    }
    this.#play(entry.resampler.push(audio.pcm));
  }

  #play(pcm: Buffer): void {
    if (pcm.length === 0) return;
    const durationMs = (pcm.length / 2 / VOICE_RELAY_SAMPLE_RATE) * 1_000;
    this.#playsUntilMs = Math.max(this.#clock(), this.#playsUntilMs) + durationMs;
    for (const listener of [...this.#audioListeners]) listener(pcm);
  }

  #remember(text: string): void {
    this.#recentlySaid.push(text);
    if (this.#recentlySaid.length > REMEMBERED_LINES) this.#recentlySaid.shift();
  }

  #onSpeechMade(id: string | undefined): void {
    const entry = this.#speech.find((candidate) => candidate.id === id);
    if (!entry) return;
    const { startMs } = entry;
    if (startMs === null) {
      this.#speech = this.#speech.filter((candidate) => candidate !== entry);
      return;
    }
    const endMs = this.#playsUntilMs + PLAYBACK_LAG_MS;
    this.#after(this.#playbackTimers, endMs - this.#clock(), () => {
      this.#speech = this.#speech.filter((candidate) => candidate !== entry);
      this.#emit({
        type: "said",
        eventId: randomUUID(),
        delta: "",
        startMs,
        endMs,
        line: entry.text,
      });
      if (this.#speech.length === 0) this.#signal("agentAudioDone");
    });
  }

  #onRefused(event: z.infer<typeof roomEventSchema>): void {
    const detail = secretRedactor.scrub(event.message ?? event.code ?? "unknown error");
    const entry = this.#speech.find((candidate) => candidate.id === event.id);
    if (!entry) {
      logger.warn({ code: event.code, detail: detail.slice(0, 240) }, "Calls: pi-speech warning");
      return;
    }
    this.#speech = this.#speech.filter((candidate) => candidate !== entry);
    this.#emit({
      type: "error",
      eventId: randomUUID(),
      code: event.code ?? "PI_SPEECH_ERROR",
      message: `pi-speech could not say a reply: ${detail.slice(0, 200)}`,
    });
  }

  #onSpeechStart(): void {
    const startMs = Math.max(0, this.#clock() - SPEECH_DETECT_LAG_MS);
    this.#utterances.push({
      startMs,
      endMs: null,
      overlapsBot: startMs < this.#playsUntilMs + PLAYBACK_LAG_MS && this.#playsUntilMs > 0,
      cutIn: false,
    });
  }

  #onInterim(text: string): void {
    const utterance = this.#utterances.at(-1);
    if (!utterance || utterance.cutIn || !this.#speaks() || !hasRealWords(text)) return;
    if (utterance.overlapsBot && !isSurelyOwner(text, this.#recentlySaid)) return;
    this.#cutIn(utterance);
  }

  #onSpeechEnd(): void {
    const utterance = this.#utterances.find((candidate) => candidate.endMs === null);
    if (!utterance) return;
    utterance.endMs = Math.max(utterance.startMs, this.#clock());
    this.#after(this.#timers, LOST_TRANSCRIPT_MS, () => {
      if (this.#utterances.includes(utterance)) this.#onFinal(utterance, "");
    });
  }

  #speaks(): boolean {
    return this.#speech.some((entry) => entry.asked);
  }

  #cutIn(utterance: Utterance): void {
    utterance.cutIn = true;
    if (!this.#speaks()) return;
    this.#send({ type: "cancel" });
    this.#speech = [];
    this.#playsUntilMs = this.#clock();
    for (const timer of this.#playbackTimers) clearTimeout(timer);
    this.#playbackTimers.clear();
    this.#signal("userStartedSpeaking");
    this.#emit({ type: "interrupted", eventId: randomUUID() });
  }

  #onFinal(utterance: Utterance | undefined, transcript: string): void {
    if (!utterance) return;
    this.#utterances.splice(this.#utterances.indexOf(utterance), 1);
    const text = utterance.overlapsBot ? withoutEcho(transcript, this.#recentlySaid) : transcript;
    if (hasRealWords(text)) {
      const interrupted = utterance.cutIn || this.#speech.some((entry) => entry.startMs !== null);
      if (interrupted && !utterance.cutIn) this.#cutIn(utterance);
      const hush = interrupted && !this.#wordsWaiting && isHushCommand(text);
      this.#emit({
        type: "heard",
        eventId: randomUUID(),
        delta: `${text.trim()} `,
        complete: true,
        ...(hush ? { hush } : {}),
        startMs: utterance.startMs,
        endMs: utterance.endMs ?? this.#clock(),
      });
      if (!hush) this.#wordsWaiting = true;
    }
    if (this.#utterances.length === 0 && this.#wordsWaiting) {
      this.#wordsWaiting = false;
      this.#emit({
        type: "needsWork",
        eventId: randomUUID(),
        delegationId: randomUUID(),
        wordsComplete: true,
      });
    }
    this.#askForSpeech();
  }
}

function silence(ms: number): Buffer {
  return Buffer.alloc(Math.round((VOICE_RELAY_SAMPLE_RATE * ms) / 1_000) * 2);
}
