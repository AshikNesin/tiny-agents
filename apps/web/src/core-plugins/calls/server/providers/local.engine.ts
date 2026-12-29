import { availableParallelism } from "node:os";
import { app } from "../../../../server/app-root";
import { loadRecognizer } from "../../../dictation/server/public";
import { LOCAL_VOICES, type LocalVoice, type SpeechSpeed } from "../../contract";
import { detectorPath, localVoiceStatus, voicePaths } from "./local.models";

const MAX_THREADS = 4;
const VOICE_STEPS = 5;
const WARM_UP_SAMPLES = 8_000;

interface Speech {
  readonly pcm: Buffer;
  readonly sampleRate: number;
}

export interface Ears {
  speechChances(pcm: Float32Array): Promise<readonly number[]>;
  recognize(pcm: Float32Array): Promise<string>;
  close(): void;
}

export interface Mouth {
  speak(text: string, voice: LocalVoice, speed: number): Promise<Speech>;
}

export interface LocalVoiceEngine {
  ready(): Promise<boolean>;
  openEars(): Promise<Ears>;
  openMouth(): Promise<Mouth>;
}

const threads = () => Math.min(MAX_THREADS, availableParallelism());

function toPcm16(samples: Float32Array): Buffer {
  const pcm = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32_767), i * 2);
  }
  return pcm;
}

function reportedToCaller(): void {}

async function openEars(): Promise<Ears> {
  const { TranscribeModel } = await import("transcribe-cpp");
  const [recognizer, detector] = await Promise.all([
    loadRecognizer(),
    TranscribeModel.load(detectorPath(), { backend: "cpu" }),
  ]);
  const listening = detector.createVadSession({ nThreads: 1 });
  const reading = recognizer.createSession({ nThreads: threads() });
  const close = () => {
    reading.dispose();
    listening.dispose();
    detector.dispose();
  };
  try {
    await reading.run(new Float32Array(WARM_UP_SAMPLES));
  } catch (error) {
    close();
    throw error;
  }
  let last: Promise<unknown> = Promise.resolve();
  return {
    speechChances: async (pcm) => (await listening.streamFeed(pcm)).probs,
    recognize(pcm) {
      const text = last.then(async () => (await reading.run(pcm)).text.trim());
      last = text.catch(reportedToCaller);
      return text;
    },
    close: () => void last.then(close),
  };
}

async function openMouth(): Promise<Mouth> {
  const { OfflineTts } = (await import("sherpa-onnx-node")).default;
  const voices = await OfflineTts.createAsync({
    model: { supertonic: voicePaths(), numThreads: threads(), provider: "cpu" },
    maxNumSentences: 1,
  });
  return {
    async speak(text, voice, speed) {
      const { samples, sampleRate } = await voices.generateAsync({
        text,
        enableExternalBuffer: false,
        generationConfig: {
          sid: LOCAL_VOICES.indexOf(voice),
          speed,
          numSteps: VOICE_STEPS,
          extra: { lang: "en" },
        },
      });
      return { pcm: toPcm16(samples), sampleRate };
    },
  };
}

const ENGINE_KEY = "calls.localVoiceEngine";

const nativeEngine: LocalVoiceEngine = {
  ready: async () => (await localVoiceStatus()).state === "ready",
  openEars,
  openMouth,
};

export function localVoiceEngine(): LocalVoiceEngine {
  return (app().pluginState.get(ENGINE_KEY) as LocalVoiceEngine | undefined) ?? nativeEngine;
}

export function setLocalVoiceEngineForTests(engine: LocalVoiceEngine | null): void {
  if (engine) app().pluginState.set(ENGINE_KEY, engine);
  else app().pluginState.delete(ENGINE_KEY);
}

function wavHeader({ pcm, sampleRate }: Speech): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8, "latin1");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "latin1");
  header.writeUInt32LE(pcm.length, 40);
  return header;
}

const SAMPLE_TEXT = "Hi, this is how I will sound when you call me.";

export async function speakSample(input: {
  voice: LocalVoice;
  speechSpeed: SpeechSpeed;
}): Promise<Buffer> {
  const mouth = await localVoiceEngine().openMouth();
  const speech = await mouth.speak(SAMPLE_TEXT, input.voice, input.speechSpeed);
  return Buffer.concat([wavHeader(speech), speech.pcm]);
}
