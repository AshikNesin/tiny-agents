export const DUCK_VOLUME = 0.15;
export const FULL_VOLUME = 1;
const SPEECH_HOLD_MS = 120;
const QUIET_RESTORE_MS = 600;
export const PLAYBACK_ACTIVE_THRESHOLD = 0.015;
const MIN_MIC_SPEECH_LEVEL = 0.03;
const ECHO_MARGIN_RATIO = 1.8;
const ECHO_MARGIN_FLOOR = 0.02;
const RELEASE_MARGIN_RATIO = 1.3;
const RELEASE_MARGIN_FLOOR = 0.01;
const BASELINE_ALPHA = 0.12;
const SAMPLE_INTERVAL_MS = 30;

export interface DuckingState {
  readonly ducked: boolean;
  readonly volume: number;
  readonly echoBaseline: number;
  readonly speechForMs: number;
  readonly quietForMs: number;
  readonly wasPlaying: boolean;
}

export interface DuckingSample {
  readonly micLevel: number;
  readonly remoteLevel: number;
  readonly muted: boolean;
  readonly dtMs: number;
}

export function createDuckingState(): DuckingState {
  return {
    ducked: false,
    volume: FULL_VOLUME,
    echoBaseline: 0,
    speechForMs: 0,
    quietForMs: 0,
    wasPlaying: false,
  };
}

export function stepDucking(state: DuckingState, sample: DuckingSample): DuckingState {
  const dtMs = Math.max(0, sample.dtMs);
  const playing = sample.remoteLevel >= PLAYBACK_ACTIVE_THRESHOLD;

  if (sample.muted) {
    if (!state.ducked) {
      return {
        ...state,
        speechForMs: 0,
        quietForMs: 0,
        wasPlaying: playing,
      };
    }
    const quietForMs = state.quietForMs + dtMs;
    if (quietForMs >= QUIET_RESTORE_MS) {
      return {
        ...state,
        ducked: false,
        volume: FULL_VOLUME,
        speechForMs: 0,
        quietForMs: 0,
        wasPlaying: playing,
      };
    }
    return { ...state, speechForMs: 0, quietForMs, wasPlaying: playing };
  }

  if (state.ducked) {
    const releaseThreshold = Math.max(
      MIN_MIC_SPEECH_LEVEL,
      state.echoBaseline * RELEASE_MARGIN_RATIO + RELEASE_MARGIN_FLOOR,
    );
    if (playing && sample.micLevel >= releaseThreshold) {
      return { ...state, quietForMs: 0, wasPlaying: playing };
    }
    const quietForMs = state.quietForMs + dtMs;
    if (quietForMs >= QUIET_RESTORE_MS) {
      return {
        ...state,
        ducked: false,
        volume: FULL_VOLUME,
        speechForMs: 0,
        quietForMs: 0,
        wasPlaying: playing,
      };
    }
    return { ...state, quietForMs, wasPlaying: playing };
  }

  if (!playing) {
    const nextBaseline =
      state.echoBaseline === 0
        ? sample.micLevel
        : state.echoBaseline * (1 - BASELINE_ALPHA) + sample.micLevel * BASELINE_ALPHA;
    return {
      ...state,
      echoBaseline: nextBaseline,
      speechForMs: 0,
      quietForMs: 0,
      wasPlaying: false,
    };
  }

  if (!state.wasPlaying) {
    return {
      ...state,
      echoBaseline: Math.max(state.echoBaseline, sample.micLevel),
      speechForMs: 0,
      quietForMs: 0,
      wasPlaying: true,
    };
  }

  const triggerThreshold = Math.max(
    MIN_MIC_SPEECH_LEVEL,
    state.echoBaseline * ECHO_MARGIN_RATIO + ECHO_MARGIN_FLOOR,
  );
  if (sample.micLevel >= triggerThreshold) {
    const speechForMs = state.speechForMs + dtMs;
    if (speechForMs >= SPEECH_HOLD_MS) {
      return {
        ...state,
        ducked: true,
        volume: DUCK_VOLUME,
        speechForMs: 0,
        quietForMs: 0,
        wasPlaying: true,
      };
    }
    return { ...state, speechForMs, quietForMs: 0, wasPlaying: true };
  }

  const nextBaseline = state.echoBaseline * (1 - BASELINE_ALPHA) + sample.micLevel * BASELINE_ALPHA;
  return {
    ...state,
    echoBaseline: nextBaseline,
    speechForMs: 0,
    quietForMs: 0,
    wasPlaying: true,
  };
}

function rmsOf(analyser: AnalyserNode, buffer: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const sample = buffer[i] ?? 0;
    sum += sample * sample;
  }
  return Math.sqrt(sum / buffer.length);
}

export function attachDuckingMonitor(input: {
  micStream: MediaStream;
  remoteStream: MediaStream;
  audio: HTMLAudioElement;
  isMuted: () => boolean;
  onLevels?: (levels: { mic: number; bot: number }) => void;
  onAnalysers?: (analysers: { mic: AnalyserNode | null; bot: AnalyserNode | null }) => void;
}): () => void {
  if (typeof AudioContext === "undefined") return () => {};
  let context: AudioContext;
  try {
    context = new AudioContext();
  } catch {
    return () => {};
  }
  let micAnalyser: AnalyserNode;
  let remoteAnalyser: AnalyserNode;
  try {
    micAnalyser = context.createAnalyser();
    micAnalyser.fftSize = 512;
    remoteAnalyser = context.createAnalyser();
    remoteAnalyser.fftSize = 512;
    context.createMediaStreamSource(input.micStream).connect(micAnalyser);
    context.createMediaStreamSource(input.remoteStream).connect(remoteAnalyser);
    input.onAnalysers?.({ mic: micAnalyser, bot: remoteAnalyser });
  } catch {
    void context.close().catch((closeError: unknown) => {
      console.warn("Could not close audio context after ducking setup failure", closeError);
    });
    return () => {};
  }

  const micBuffer = new Float32Array(new ArrayBuffer(micAnalyser.fftSize * 4));
  const remoteBuffer = new Float32Array(new ArrayBuffer(remoteAnalyser.fftSize * 4));
  let state = createDuckingState();
  let lastTick = performance.now();

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tick = () => {
    if (stopped) return;
    const now = performance.now();
    const dtMs = now - lastTick;
    lastTick = now;
    const micLevel = input.isMuted() ? 0 : rmsOf(micAnalyser, micBuffer);
    const remoteLevel = rmsOf(remoteAnalyser, remoteBuffer);
    input.onLevels?.({ mic: micLevel, bot: remoteLevel });
    state = stepDucking(state, {
      micLevel,
      remoteLevel,
      muted: input.isMuted(),
      dtMs,
    });
    input.audio.volume = state.volume;
    timer = setTimeout(tick, SAMPLE_INTERVAL_MS);
  };
  timer = setTimeout(tick, SAMPLE_INTERVAL_MS);

  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    input.onAnalysers?.({ mic: null, bot: null });
    input.onLevels?.({ mic: 0, bot: 0 });
    input.audio.volume = FULL_VOLUME;
    void context.close().catch((closeError: unknown) => {
      console.warn("Could not close audio context on ducking cleanup", closeError);
    });
  };
}
