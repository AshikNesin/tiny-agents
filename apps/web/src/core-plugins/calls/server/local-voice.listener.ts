// Adapted from pi-roam-voice by Mario Zechner (https://github.com/badlogic/pi-roam-voice, MIT), speech/crates/server/src/segmenter.rs.
import type { Ears } from "./local-voice.engine";

export const MIC_SAMPLE_RATE = 16_000;
const FRAME_SAMPLES = 512;
const FRAME_MS = (FRAME_SAMPLES / MIC_SAMPLE_RATE) * 1_000;
const SPEECH_CHANCE = 0.5;
const SILENCE_CHANCE = 0.35;
const MIN_SPEECH_FRAMES = 5;
const LOOK_AHEAD_FRAMES = 6;
const PREROLL_SAMPLES = MIC_SAMPLE_RATE * 0.75;
const LINGER_MS = 250;
const LONG_UTTERANCE_SAMPLES = MIC_SAMPLE_RATE * 30;
const MAX_UTTERANCE_SAMPLES = MIC_SAMPLE_RATE * 60;
const GLIMPSE_EVERY_SAMPLES = MIC_SAMPLE_RATE * 0.3;
const FORGET_KEEP_SAMPLES = MIC_SAMPLE_RATE * 0.8;
const STALL_MARGIN_MS = 300;

export interface ListenerEvents {
  onStart(): void;
  wantsGlimpse(): boolean;
  onGlimpse(text: string): { forget: boolean };
  onEnd(): void;
  onText(text: string): void;
  onError(error: unknown): void;
}

function join(chunks: readonly Float32Array[]): Float32Array {
  const joined = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.length;
  }
  return joined;
}

function reportedWhereUsed(): void {}

export class LocalListener {
  readonly #ears: Ears;
  readonly #events: ListenerEvents;
  readonly #pauseFrames: number;
  readonly #stallMs: number;
  #feeding: Promise<void> = Promise.resolve();
  #texts: Promise<void> = Promise.resolve();
  #unframed = new Float32Array(0);
  #audio: Float32Array[] = [];
  #samples = 0;
  #speaking = false;
  #speechFrames = 0;
  #silentFrames = 0;
  #utterance = 0;
  #glimpsedAt = 0;
  #glimpsing = false;
  #ahead: Promise<string> | null = null;
  #stall: ReturnType<typeof setTimeout> | undefined;
  #closed = false;

  constructor(ears: Ears, pauseMs: number, events: ListenerEvents) {
    this.#ears = ears;
    this.#events = events;
    this.#pauseFrames = Math.ceil((pauseMs + LINGER_MS) / FRAME_MS);
    this.#stallMs = pauseMs + STALL_MARGIN_MS;
  }

  hear(pcm: Float32Array): void {
    if (this.#closed || pcm.length === 0) return;
    this.#feeding = this.#feeding
      .then(() => this.#feed(pcm))
      .catch((error: unknown) => {
        if (!this.#closed) this.#events.onError(error);
      });
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#stall);
    await Promise.allSettled([this.#feeding, this.#texts]);
    this.#ears.close();
  }

  async #feed(pcm: Float32Array): Promise<void> {
    if (this.#closed) return;
    const chances = await this.#ears.speechChances(pcm);
    if (this.#closed) return;
    const pending = join([this.#unframed, pcm]);
    let at = 0;
    for (const chance of chances) {
      this.#frame(pending.slice(at, at + FRAME_SAMPLES), chance);
      at += FRAME_SAMPLES;
    }
    this.#unframed = pending.slice(at);
    this.#watchForStall();
  }

  #watchForStall(): void {
    clearTimeout(this.#stall);
    if (!this.#speaking) return;
    this.#stall = setTimeout(() => {
      if (this.#speaking && !this.#closed) this.#end();
    }, this.#stallMs);
    this.#stall.unref?.();
  }

  #frame(frame: Float32Array, chance: number): void {
    this.#audio.push(frame);
    this.#samples += frame.length;
    if (!this.#speaking) {
      this.#speechFrames = chance >= SPEECH_CHANCE ? this.#speechFrames + 1 : 0;
      if (this.#speechFrames >= MIN_SPEECH_FRAMES) this.#start();
      else this.#forgetBefore(PREROLL_SAMPLES);
      return;
    }
    if (chance >= SPEECH_CHANCE || (this.#silentFrames === 0 && chance >= SILENCE_CHANCE)) {
      this.#silentFrames = 0;
      this.#ahead = null;
    } else {
      this.#silentFrames += 1;
    }
    if (this.#silentFrames === LOOK_AHEAD_FRAMES) this.#ahead = this.#read();
    const long = this.#samples >= LONG_UTTERANCE_SAMPLES;
    const pause = long ? LOOK_AHEAD_FRAMES : this.#pauseFrames;
    if (this.#silentFrames >= pause || this.#samples >= MAX_UTTERANCE_SAMPLES) this.#end();
    else this.#glimpse();
  }

  #forgetBefore(keep: number): void {
    while (this.#audio.length > 0 && this.#samples - this.#audio[0]!.length >= keep) {
      this.#samples -= this.#audio.shift()!.length;
    }
  }

  #start(): void {
    this.#speaking = true;
    this.#speechFrames = 0;
    this.#silentFrames = 0;
    this.#utterance += 1;
    this.#glimpsedAt = 0;
    this.#ahead = null;
    this.#events.onStart();
    this.#glimpse();
  }

  #read(): Promise<string> {
    const text = this.#ears.recognize(join(this.#audio));
    text.catch(reportedWhereUsed);
    return text;
  }

  #glimpse(): void {
    if (this.#glimpsing || this.#ahead || !this.#events.wantsGlimpse()) return;
    if (this.#glimpsedAt > 0 && this.#samples - this.#glimpsedAt < GLIMPSE_EVERY_SAMPLES) return;
    const utterance = this.#utterance;
    const glimpsed = this.#samples;
    this.#glimpsedAt = glimpsed;
    this.#glimpsing = true;
    void this.#read()
      .then((text) => {
        if (!this.#speaking || this.#closed || utterance !== this.#utterance) return;
        if (!this.#events.onGlimpse(text).forget) return;
        const before = this.#samples;
        this.#forgetBefore(before - glimpsed + FORGET_KEEP_SAMPLES);
        this.#glimpsedAt -= before - this.#samples;
      })
      .catch((error: unknown) => {
        if (!this.#closed) this.#events.onError(error);
      })
      .finally(() => {
        this.#glimpsing = false;
      });
  }

  #end(): void {
    const text = this.#ahead ?? this.#read();
    this.#speaking = false;
    this.#ahead = null;
    this.#audio = [];
    this.#samples = 0;
    clearTimeout(this.#stall);
    this.#events.onEnd();
    this.#texts = this.#texts.then(async () => {
      let heard = "";
      try {
        heard = await text;
      } catch (error) {
        if (!this.#closed) this.#events.onError(error);
      }
      if (!this.#closed) this.#events.onText(heard);
    });
  }
}
