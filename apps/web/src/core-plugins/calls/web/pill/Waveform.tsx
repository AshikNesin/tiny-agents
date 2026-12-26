import { useEffect, useRef, type RefObject } from "react";
import {
  ease,
  loudness,
  pendingBars,
  voiceBars,
  whoSpeaks,
  type CallMeters,
  type Speaker,
  type WaveMode,
} from "./levels";

const BARS = 26;
const BAR = 2.5;
const STEP = 4;
const HEIGHT = 30;
const WIDTH = BARS * STEP;

function resolveCanvasColor(el: HTMLElement, color: string): string {
  const match = /^var\((--[^)]+)\)$/.exec(color.trim());
  if (!match) return color;
  const resolved = getComputedStyle(el).getPropertyValue(match[1]!).trim();
  return resolved || getComputedStyle(el).color;
}

function barsOf(meter: AnalyserNode | null): number[] {
  if (!meter) return Array.from({ length: BARS }, () => 0);
  const bins = new Uint8Array(meter.frequencyBinCount);
  meter.getByteFrequencyData(bins);
  return voiceBars(bins, meter.context.sampleRate, BARS);
}

export function Waveform({
  mode,
  accent,
  readMeters,
  halo,
}: {
  mode: WaveMode;
  accent: string;
  readMeters: () => CallMeters;
  halo: RefObject<HTMLElement | null>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const pen = el?.getContext("2d");
    if (!el || !pen) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    el.width = WIDTH * ratio;
    el.height = HEIGHT * ratio;
    pen.scale(ratio, ratio);
    let shown: number[] = [];
    let speaker: Speaker = "bot";
    let frame = 0;
    const draw = (at: number) => {
      const { mic, bot } = readMeters();
      const mine = barsOf(mic);
      const theirs = barsOf(bot);
      speaker = whoSpeaks(speaker, loudness(mine), loudness(theirs));
      const voices = speaker === "bot" ? theirs : mine;
      const resting = voices.map(() => 0);
      const next =
        mode === "voices" ? voices : mode === "pending" ? pendingBars(at, BARS) : resting;
      shown = ease(shown, still ? resting : next);
      pen.clearRect(0, 0, WIDTH, HEIGHT);
      pen.fillStyle =
        speaker === "bot" || mode === "pending"
          ? resolveCanvasColor(el, accent)
          : getComputedStyle(el).color;
      pen.globalAlpha = mode === "resting" ? 0.4 : 1;
      pen.beginPath();
      shown.forEach((level, i) => {
        const height = Math.max(BAR, level * HEIGHT);
        pen.roundRect(i * STEP, (HEIGHT - height) / 2, BAR, height, BAR / 2);
      });
      pen.fill();
      const glow = mode === "voices" && speaker === "bot" ? loudness(shown) : 0;
      halo.current?.style.setProperty("--call-voice", (still ? 0 : glow).toFixed(3));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [mode, accent, readMeters, halo]);
  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-wave={mode}
      style={{ width: WIDTH, height: HEIGHT }}
      className="text-foreground shrink-0 max-sm:hidden"
    />
  );
}
