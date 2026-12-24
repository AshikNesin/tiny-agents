import { z } from "zod";
import { parseJson, schemaFor } from "@tiny-agents/std";
import type { DictationServerEvent } from "../contract";

const serverEvent = schemaFor<DictationServerEvent>()(
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("loading"), message: z.string(), progress: z.number() }),
    z.object({ type: z.literal("ready"), sampleRate: z.number() }),
    z.object({ type: z.literal("text"), committed: z.string(), tentative: z.string() }),
    z.object({ type: z.literal("done"), text: z.string() }),
    z.object({ type: z.literal("error"), message: z.string() }),
  ]),
);

export function readDictationEvent(text: string): DictationServerEvent {
  return parseJson("A voice input event", text, serverEvent);
}

export function spliceTranscript(prefix: string, spoken: string, suffix: string) {
  const left = prefix && spoken && !/\s$/.test(prefix) ? " " : "";
  const insertion = `${prefix}${left}${spoken}`;
  const right = spoken && suffix && !/^[\s,.;:!?)]/.test(suffix) ? " " : "";
  return { text: `${insertion}${right}${suffix}`, caret: insertion.length };
}

export function toPcm16(
  samples: Float32Array,
  fromRate: number,
  toRate: number,
): Int16Array<ArrayBuffer> {
  const ratio = fromRate / toRate;
  const out = new Int16Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j] ?? 0;
    const value = Math.max(-1, Math.min(1, sum / (end - start)));
    out[i] = Math.round(value * 32767);
  }
  return out;
}
