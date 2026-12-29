import { randomUUID } from "node:crypto";
import { errorText } from "@tiny-agents/std";
import { secretRedactor } from "@tiny-agents/agent";
import { logger } from "@groot/core/logger";
import { LOCAL_VOICES, VOICE_RELAY_SAMPLE_RATE, type SpeechEagerness } from "../../contract";
import {
  hasRealWords,
  isHushCommand,
  isOnlyEcho,
  isSurelyOwner,
  withoutEcho,
} from "../calls.turns";
import { localVoiceEngine, type Ears, type LocalVoiceEngine, type Mouth } from "./local.engine";
import { LocalListener, MIC_SAMPLE_RATE } from "./local.listener";
import { createPcmResampler } from "../pcm-resampler";
import {
  VoiceLineError,
  type LineEvent,
  type LineSignal,
  type OpenLine,
  type OpenVoiceLineInput,
  type PendingSpeech,
  type VoiceLine,
} from "../voice-line";
import type { VoiceProvider } from "../voice-provider";

const SPEECH_DETECT_LAG_MS = 250;
const PLAYBACK_LAG_MS = 300;
const PAUSE_BETWEEN_LINES_MS = 200;
const REMEMBERED_LINES = 8;

const PAUSE_MS: Readonly<Record<SpeechEagerness, number>> = {
  low: 1_300,
  medium: 800,
  high: 500,
};

interface SpokenEntry {
  readonly text: string;
  readonly about: string | undefined;
  asked: boolean;
  captioned: boolean;
  resumed: boolean;
  startMs: number | null;
}

interface Utterance {
  readonly startMs: number;
  endMs: number | null;
  readonly overlapsBot: boolean;
  echoed: boolean;
  cutIn: boolean;
}

export interface LocalVoiceOptions {
  engine?: LocalVoiceEngine;
  now?: () => number;
}

function localLine(options: LocalVoiceOptions): VoiceLine {
  const now = options.now ?? (() => performance.now());
  return {
    async open(input: OpenVoiceLineInput): Promise<OpenLine> {
      const engine = options.engine ?? localVoiceEngine();
      if (!(await engine.ready())) {
        throw new VoiceLineError(
          "NO_ACCOUNT",
          "Download the speech models in Settings → Features before starting a call.",
          409,
        );
      }
      const [ears, mouth] = await Promise.allSettled([engine.openEars(), engine.openMouth()]);
      if (ears.status === "fulfilled" && mouth.status === "fulfilled") {
        return new LocalVoiceLine(ears.value, mouth.value, input, now);
      }
      if (ears.status === "fulfilled") ears.value.close();
      const failed = ears.status === "rejected" ? ears : mouth;
      const reason = failed.status === "rejected" ? errorText(failed.reason) : "";
      throw new VoiceLineError(
        "LOCAL_VOICE_ERROR",
        `The speech models could not start: ${secretRedactor.scrub(reason).slice(0, 200)}`,
      );
    },
  };
}

function toSamples(pcm: Buffer): Float32Array {
  const samples = new Float32Array(pcm.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32_768;
  return samples;
}

class LocalVoiceLine implements OpenLine {
  readonly sessionId = randomUUID();
  readonly answer = "";
  readonly transport = "ws" as const;
  readonly readsVerbatim = true;
  readonly media = {
    sendAudio: (chunk: Uint8Array) => {
      if (!this.#closed) this.#listener.hear(toSamples(this.#mic.push(chunk)));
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

  readonly #listener: LocalListener;
  readonly #mouth: Mouth;
  readonly #voice: (typeof LOCAL_VOICES)[number];
  readonly #speed: number;
  readonly #now: () => number;
  readonly #openedAt: number;
  readonly #mic = createPcmResampler(VOICE_RELAY_SAMPLE_RATE, MIC_SAMPLE_RATE);
  readonly #listeners = new Set<(event: LineEvent) => void>();
  readonly #audioListeners = new Set<(chunk: Buffer) => void>();
  readonly #signalListeners = new Set<(signal: LineSignal) => void>();
  readonly #playbackTimers = new Set<ReturnType<typeof setTimeout>>();
  readonly #utterances: Utterance[] = [];
  readonly #recentlySaid: string[] = [];
  #speech: SpokenEntry[] = [];
  #speaking: Promise<void> = Promise.resolve();
  #take = 0;
  #playsUntilMs = 0;
  #wordsWaiting = false;
  #closed = false;

  constructor(ears: Ears, mouth: Mouth, input: OpenVoiceLineInput, now: () => number) {
    this.#mouth = mouth;
    this.#voice = LOCAL_VOICES.find((voice) => voice === input.voice) ?? LOCAL_VOICES[0];
    this.#speed = input.speechSpeed ?? 1;
    this.#now = now;
    this.#openedAt = now();
    this.#listener = new LocalListener(ears, PAUSE_MS[input.speechEagerness], {
      onStart: () => this.#onSpeechStart(),
      wantsGlimpse: () => this.#mayPause(),
      onGlimpse: (text) => this.#onGlimpse(text),
      onEnd: () => this.#onSpeechEnd(),
      onText: (text) => this.#onText(text),
      onError: (error) => this.#fail("could not make out what you said", error),
    });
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
      text,
      about,
      asked: false,
      captioned: false,
      resumed: false,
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
    this.#closed = true;
    this.#stopPlaying();
    await this.#listener.close();
  }

  #stopPlaying(): void {
    for (const timer of this.#playbackTimers) clearTimeout(timer);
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
        logger.warn({ error, sessionId: this.sessionId }, "Local voice event listener failed");
      }
    }
  }

  #signal(name: LineSignal): void {
    for (const listener of [...this.#signalListeners]) listener(name);
  }

  #fail(what: string, error: unknown): void {
    const detail = secretRedactor.scrub(errorText(error)).slice(0, 200);
    this.#emit({
      type: "error",
      eventId: randomUUID(),
      code: "LOCAL_VOICE_ERROR",
      message: `The speech models ${what}: ${detail}`,
    });
  }

  #whenPlayed(atMs: number, run: () => void): void {
    const timer = setTimeout(
      () => {
        this.#playbackTimers.delete(timer);
        run();
      },
      Math.max(0, atMs - this.#clock()),
    );
    timer.unref?.();
    this.#playbackTimers.add(timer);
  }

  #ownerHasTheFloor(): boolean {
    return this.#utterances.some((utterance) => !utterance.overlapsBot || utterance.cutIn);
  }

  #askForSpeech(): void {
    if (this.#closed || this.#audioListeners.size === 0 || this.#ownerHasTheFloor()) return;
    const take = this.#take;
    for (const entry of this.#speech) {
      if (entry.asked) continue;
      entry.asked = true;
      this.#speaking = this.#speaking.then(() => this.#speak(entry, take));
    }
  }

  async #speak(entry: SpokenEntry, take: number): Promise<void> {
    const dropped = () => this.#closed || take !== this.#take;
    if (dropped()) return;
    let audio: Buffer;
    try {
      const speech = await this.#mouth.speak(entry.text, this.#voice, this.#speed);
      audio = createPcmResampler(speech.sampleRate, VOICE_RELAY_SAMPLE_RATE).push(speech.pcm);
    } catch (error) {
      if (dropped()) return;
      this.#speech = this.#speech.filter((candidate) => candidate !== entry);
      this.#fail("could not say a reply", error);
      return;
    }
    if (dropped()) return;
    if (this.#playsUntilMs > this.#clock()) this.#play(silence(PAUSE_BETWEEN_LINES_MS));
    const startMs = Math.max(this.#clock(), this.#playsUntilMs);
    entry.startMs = startMs;
    this.#play(audio);
    this.#whenPlayed(startMs, () => {
      this.#remember(entry.text);
      this.#signal("agentStartedSpeaking");
      if (entry.captioned) return;
      entry.captioned = true;
      this.#emit({
        type: "said",
        eventId: randomUUID(),
        delta: entry.text,
        complete: true,
        line: entry.text,
      });
    });
    const endMs = this.#playsUntilMs + PLAYBACK_LAG_MS;
    this.#whenPlayed(endMs, () => {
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

  #onSpeechStart(): void {
    const startMs = Math.max(0, this.#clock() - SPEECH_DETECT_LAG_MS);
    this.#utterances.push({
      startMs,
      endMs: null,
      overlapsBot: startMs < this.#playsUntilMs + PLAYBACK_LAG_MS && this.#playsUntilMs > 0,
      echoed: false,
      cutIn: false,
    });
  }

  #onGlimpse(text: string): { forget: boolean } {
    const utterance = this.#utterances.at(-1);
    if (!utterance || !this.#mayPause() || !hasRealWords(text)) return { forget: false };
    if (utterance.overlapsBot && !isSurelyOwner(text, this.#recentlySaid)) {
      const forget = isOnlyEcho(text, this.#recentlySaid);
      utterance.echoed ||= forget;
      return { forget };
    }
    utterance.cutIn = true;
    this.#pauseSpeech();
    return { forget: false };
  }

  #onSpeechEnd(): void {
    const utterance = this.#utterances.find((candidate) => candidate.endMs === null);
    if (!utterance) return;
    utterance.endMs = Math.max(utterance.startMs, this.#clock());
  }

  #mayPause(): boolean {
    if (this.#utterances.at(-1)?.cutIn !== false) return false;
    const current = this.#speech.find((entry) => entry.asked);
    return current !== undefined && !current.resumed;
  }

  #pauseSpeech(): void {
    this.#take += 1;
    this.#playsUntilMs = this.#clock();
    this.#stopPlaying();
    for (const entry of this.#speech) {
      if (entry.startMs !== null) entry.resumed = true;
      entry.asked = false;
      entry.startMs = null;
    }
    this.#signal("userStartedSpeaking");
  }

  #onText(transcript: string): void {
    const utterance = this.#utterances.shift();
    if (!utterance) return;
    const text = utterance.overlapsBot
      ? withoutEcho(transcript, this.#recentlySaid, utterance.echoed)
      : transcript;
    if (hasRealWords(text)) {
      const interrupted = utterance.cutIn || this.#speech.some((entry) => entry.startMs !== null);
      if (interrupted) {
        if (!utterance.cutIn) this.#pauseSpeech();
        this.#speech = [];
        this.#emit({ type: "interrupted", eventId: randomUUID() });
      }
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

export function local(options: LocalVoiceOptions = {}): VoiceProvider<"local"> {
  return {
    name: "local",
    rates: { activePerSecond: 0, standbyPerSecond: 0 },
    ...localLine(options),
    credential: async () => "",
  };
}
