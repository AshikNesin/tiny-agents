import type { LineMedia } from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import type {
  Ears,
  LocalVoiceEngine,
  Mouth,
} from "../../../../apps/web/src/core-plugins/calls/server/providers/local.engine";
import { until } from "../../fixtures/until";

const FRAME = 512;
const LOUD = 0.1;

function tone(rate: number, ms: number, level = 0.5): Buffer {
  const pcm = Buffer.alloc(Math.round((rate * ms) / 1_000) * 2);
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(level * 32_767), i * 2);
  return pcm;
}

const isLoud = (pcm: Float32Array) => pcm.some((sample) => Math.abs(sample) > LOUD);

export class FakeLocalVoice implements LocalVoiceEngine {
  readonly said: { text: string; voice: string; speed: number }[] = [];
  readonly readings: Float32Array[] = [];
  modelsReady = true;
  speechMs = 40;
  failToOpen = "";
  failToSpeak = "";
  failToHear = "";
  openEarsCount = 0;
  #carry = 0;
  #words = "";
  #glimpse = "";
  #finals = 0;

  async ready(): Promise<boolean> {
    return this.modelsReady;
  }

  async openEars(): Promise<Ears> {
    this.openEarsCount += 1;
    return {
      speechChances: async (pcm) => {
        const frames = Math.floor((this.#carry + pcm.length) / FRAME);
        this.#carry = (this.#carry + pcm.length) % FRAME;
        return Array.from({ length: frames }, () => (isLoud(pcm) ? 0.9 : 0));
      },
      recognize: async (pcm) => {
        this.readings.push(pcm);
        if (isLoud(pcm.subarray(-FRAME))) return this.#glimpse;
        this.#finals += 1;
        if (this.failToHear) throw new Error(this.failToHear);
        return this.#words;
      },
      close: () => {
        this.openEarsCount -= 1;
      },
    };
  }

  async openMouth(): Promise<Mouth> {
    if (this.failToOpen) throw new Error(this.failToOpen);
    return {
      speak: async (text, voice, speed) => {
        if (this.failToSpeak) throw new Error(this.failToSpeak);
        this.said.push({ text, voice, speed });
        return { pcm: tone(44_100, this.speechMs), sampleRate: 44_100 };
      },
    };
  }

  async hear(media: LineMedia, words: string, glimpse = ""): Promise<void> {
    this.#words = words;
    this.#glimpse = glimpse;
    const finals = this.#finals;
    for (let i = 0; i < 10; i++) {
      media.sendAudio(tone(24_000, 40));
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    for (let i = 0; i < 40; i++) media.sendAudio(tone(24_000, 40, 0));
    await until(() => this.#finals > finals, `"${words}" is recognized`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  spoken(): string[] {
    return this.said.map(({ text }) => text);
  }
}
