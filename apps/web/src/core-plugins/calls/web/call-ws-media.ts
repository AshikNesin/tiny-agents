import { CALLS_WS_PATH, VOICE_RELAY_SAMPLE_RATE } from "../contract";
import type { CallMeters } from "./pill/levels";

const PROCESSOR_SIZE = 4_096;
const LEVEL_INTERVAL_MS = 50;
const AUDIO_CONTEXT_TAIL = "Could not close the call audio context";
const MAX_PLAYBACK_LAG_S = 1;
const WAKE_AUDIO_EVENTS = ["pointerdown", "keydown", "visibilitychange"] as const;
const MAX_PREROLL_CHUNKS = 24;

export function relayUrl(ticket: string, origin = window.location.origin): string {
  const scheme = origin.startsWith("https:") ? "wss:" : "ws:";
  return `${scheme}//${new URL(origin).host}${CALLS_WS_PATH}?ticket=${encodeURIComponent(ticket)}`;
}

export interface RelayMediaInput {
  url: string;
  stream: MediaStream;
  preroll?: ArrayBuffer[];
  createSocket?: (url: string) => WebSocket;
  createContext?: () => AudioContext;
}

export interface RelayMediaCallbacks {
  isMuted(): boolean;
  isAsleep(): boolean;
  onLevels(levels: { mic: number; bot: number }): void;
  onMeters(meters: CallMeters): void;
  onUserStartedSpeaking(): void;
  onClosed(): void;
}

export interface RelayMedia {
  close(): void;
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return samples.length > 0 ? Math.sqrt(sum / samples.length) : 0;
}

function resample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const next = Math.min(samples.length - 1, index + 1);
    const mix = position - index;
    out[i] = samples[index]! * (1 - mix) + samples[next]! * mix;
  }
  return out;
}

function floatToInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i]! * 32768)));
  }
  return out;
}

function int16ToFloat(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(bytes.byteLength >> 1);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

export async function openRelayMedia(
  input: RelayMediaInput & {
    createSocket?: (url: string) => WebSocket;
    createContext?: () => AudioContext;
  },
  cb: RelayMediaCallbacks,
): Promise<RelayMedia> {
  const AudioCtor = input.createContext ?? (() => new AudioContext());
  const ctx = AudioCtor();
  const wakeAudio = () => {
    if (ctx.state === "running" || ctx.state === "closed") return;
    void ctx.resume().catch((resumeError: unknown) => {
      console.warn("The call audio stays paused until the next tap", resumeError);
    });
  };
  wakeAudio();
  for (const name of WAKE_AUDIO_EVENTS) document.addEventListener(name, wakeAudio, true);

  const source = ctx.createMediaStreamSource(input.stream);
  const micAnalyser = ctx.createAnalyser();
  micAnalyser.fftSize = 512;
  source.connect(micAnalyser);
  const processor = ctx.createScriptProcessor(PROCESSOR_SIZE, 1, 1);
  micAnalyser.connect(processor);
  const silence = ctx.createGain();
  silence.gain.value = 0;
  processor.connect(silence).connect(ctx.destination);

  const playback = ctx.createGain();
  const botAnalyser = ctx.createAnalyser();
  botAnalyser.fftSize = 512;
  playback.connect(botAnalyser).connect(ctx.destination);

  const socket = (input.createSocket ?? ((url) => new WebSocket(url)))(input.url);
  const micWindow = new Float32Array(micAnalyser.fftSize);
  const botWindow = new Float32Array(botAnalyser.fftSize);
  const playing = new Set<AudioBufferSourceNode>();
  let nextStart = ctx.currentTime;
  let closed = false;
  let intentional = false;
  let connected = false;

  const stopPlayback = () => {
    for (const node of playing) node.stop();
    playing.clear();
    nextStart = ctx.currentTime;
  };

  processor.onaudioprocess = (event) => {
    const inputBuffer = event.inputBuffer.getChannelData(0);
    if (!connected || cb.isMuted()) return;
    const pcm = floatToInt16(resample(inputBuffer, ctx.sampleRate, VOICE_RELAY_SAMPLE_RATE));
    const frame = pcm.buffer.slice(0) as ArrayBuffer;
    if (cb.isAsleep() || socket.readyState !== WebSocket.OPEN) {
      const preroll = input.preroll;
      if (preroll) {
        preroll.push(frame);
        if (preroll.length > MAX_PREROLL_CHUNKS)
          preroll.splice(0, preroll.length - MAX_PREROLL_CHUNKS);
      }
      return;
    }
    socket.send(frame);
  };

  let levelTimer: ReturnType<typeof setTimeout> | null = null;
  const sampleLevels = () => {
    micAnalyser.getFloatTimeDomainData(micWindow);
    botAnalyser.getFloatTimeDomainData(botWindow);
    cb.onLevels({ mic: rms(micWindow), bot: rms(botWindow) });
    levelTimer = setTimeout(sampleLevels, LEVEL_INTERVAL_MS);
  };
  levelTimer = setTimeout(sampleLevels, LEVEL_INTERVAL_MS);

  const play = (bytes: Uint8Array) => {
    const samples = int16ToFloat(bytes);
    if (samples.length === 0) return;
    const buffer = ctx.createBuffer(1, samples.length, VOICE_RELAY_SAMPLE_RATE);
    buffer.copyToChannel(new Float32Array(samples), 0);
    if (nextStart < ctx.currentTime - MAX_PLAYBACK_LAG_S) nextStart = ctx.currentTime + 0.02;
    if (nextStart < ctx.currentTime) nextStart = ctx.currentTime;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(playback);
    node.onended = () => playing.delete(node);
    playing.add(node);
    node.start(nextStart);
    nextStart += buffer.duration;
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (levelTimer !== null) clearTimeout(levelTimer);
    for (const name of WAKE_AUDIO_EVENTS) document.removeEventListener(name, wakeAudio, true);
    processor.onaudioprocess = null;
    stopPlayback();
    for (const node of [source, micAnalyser, processor, silence, playback, botAnalyser]) {
      node.disconnect();
    }
    void ctx.close().catch((closeError: unknown) => {
      console.warn(AUDIO_CONTEXT_TAIL, closeError);
    });
  };

  socket.binaryType = "arraybuffer";
  socket.onopen = () => {
    connected = true;
    for (const frame of input.preroll?.splice(0) ?? []) socket.send(frame);
  };
  socket.onmessage = (message) => {
    if (typeof message.data === "string") {
      if (message.data.includes('"userStartedSpeaking"')) {
        stopPlayback();
        cb.onUserStartedSpeaking();
      }
      return;
    }
    if (closed) return;
    play(new Uint8Array(message.data as ArrayBuffer));
  };
  socket.onclose = () => {
    cleanup();
    if (!intentional) cb.onClosed();
  };
  cb.onMeters({ mic: micAnalyser, bot: botAnalyser });

  return {
    close() {
      intentional = true;
      cleanup();
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    },
  };
}
