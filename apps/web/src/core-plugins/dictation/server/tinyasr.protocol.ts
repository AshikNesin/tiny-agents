import type { SpeechEvent, SpeechWord } from "./tinyasr.text";

export interface SpeechWorkerData {
  readonly wasm: string;
  readonly vad: string;
}

export type SpeechRequest =
  | { readonly op: "open"; readonly pack: string; readonly language: string }
  | { readonly op: "push"; readonly session: number; readonly pcm: Float32Array }
  | { readonly op: "finish"; readonly session: number }
  | { readonly op: "free"; readonly session: number }
  | {
      readonly op: "transcribe";
      readonly pack: string;
      readonly language: string;
      readonly pcm: Float32Array;
    };

export interface SpeechReplies {
  open: number;
  push: SpeechEvent[];
  finish: SpeechEvent[];
  free: null;
  transcribe: SpeechWord[];
}

export type SpeechMessage = SpeechRequest & { readonly id: number };

export type SpeechReply =
  | { readonly id: number; readonly ok: true; readonly value: SpeechReplies[SpeechRequest["op"]] }
  | { readonly id: number; readonly ok: false; readonly error: string };
