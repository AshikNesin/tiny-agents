export interface CallMeters {
  mic: AnalyserNode | null;
  bot: AnalyserNode | null;
}

export type WaveMode = "voices" | "pending" | "resting";

const VOICE_FROM_HZ = 200;
const VOICE_TO_HZ = 5_000;
const QUIET = 0.22;
const GAIN = 1.9;
const RISE = 0.34;
const FALL = 0.12;
const SPEAKS = 0.08;
const TAKES_OVER = 1.5;

export function voiceBars(bins: Uint8Array, sampleRate: number, count: number): number[] {
  const half = Math.ceil(count / 2);
  const perBin = sampleRate / 2 / bins.length;
  const from = Math.max(1, Math.floor(VOICE_FROM_HZ / perBin));
  const to = Math.min(bins.length, Math.ceil(VOICE_TO_HZ / perBin));
  const bands = Array.from({ length: half }, (_, i) => {
    const start = Math.floor(from * (to / from) ** (i / half));
    const end = Math.max(start + 1, Math.floor(from * (to / from) ** ((i + 1) / half)));
    let sum = 0;
    for (let bin = start; bin < end; bin++) sum += (bins[bin] ?? 0) / 255;
    return Math.min(1, Math.max(0, sum / (end - start) - QUIET) * GAIN);
  });
  return Array.from({ length: count }, (_, i) => {
    const fromCentre = i < half ? half - 1 - i : i - (count - half);
    return bands[fromCentre] ?? 0;
  });
}

export function pendingBars(at: number, count: number): number[] {
  const head = ((at / 40) % (count + 10)) - 5;
  return Array.from({ length: count }, (_, i) => Math.max(0, 1 - Math.abs(i - head) / 4) * 0.45);
}

export function ease(shown: readonly number[], next: readonly number[]): number[] {
  return next.map((level, i) => {
    const now = shown[i] ?? 0;
    return now + (level - now) * (level > now ? RISE : FALL);
  });
}

export function loudness(bars: readonly number[]): number {
  return bars.length === 0 ? 0 : bars.reduce((sum, bar) => sum + bar, 0) / bars.length;
}

export type Speaker = "owner" | "bot";

export function whoSpeaks(before: Speaker, owner: number, bot: number): Speaker {
  if (Math.max(owner, bot) < SPEAKS) return before;
  if (before === "bot") return owner > bot * TAKES_OVER ? "owner" : "bot";
  return bot > owner * TAKES_OVER ? "bot" : "owner";
}
