import type { SpeechEagerness, VoiceCallErrorCode, VoiceCallTransport } from "../contract";

export interface SpokenLine {
  role: "user" | "assistant";
  text: string;
}

export interface PendingSpeech {
  readonly text: string;
  readonly about?: string;
}

export type LineEvent =
  | { type: "started"; eventId: string }
  | {
      type: "heard";
      eventId: string;
      delta: string;
      complete?: boolean;
      hush?: boolean;
      startMs?: number;
      endMs?: number;
    }
  | {
      type: "said";
      eventId: string;
      delta: string;
      complete?: boolean;
      line?: string;
      startMs?: number;
      endMs?: number;
    }
  | {
      type: "needsWork";
      eventId: string;
      delegationId: string;
      offsetMs?: number;
      wordsComplete?: boolean;
    }
  | { type: "interrupted"; eventId: string }
  | { type: "usage"; eventId: string; seconds: number }
  | { type: "asleep"; eventId: string }
  | { type: "awake"; eventId: string }
  | { type: "closed"; eventId?: string; seconds?: number; reason?: string }
  | { type: "error"; eventId?: string; message: string; code?: string };

export interface OpenVoiceLineInput {
  offer?: string;
  persona: string;
  history: readonly SpokenLine[];
  openingDirective?: string;
  greeting?: string;
  openingSpeech?: readonly PendingSpeech[];
  voice: string;
  speechEagerness: SpeechEagerness;
  thinkModel?: string;
  speechSpeed?: number;
  apiKey: string;
  serverUrl?: string;
}

export type LineSignal = "userStartedSpeaking" | "agentStartedSpeaking" | "agentAudioDone";

export interface LineMedia {
  sendAudio(chunk: Uint8Array): void;
  onAudio(listener: (chunk: Buffer) => void): () => void;
  onSignal(listener: (signal: LineSignal) => void): () => void;
}

export interface OpenLine {
  readonly sessionId: string;
  readonly answer: string;
  readonly transport: VoiceCallTransport;
  readonly media?: LineMedia;
  readonly readsVerbatim?: boolean;
  onEvent(listener: (event: LineEvent) => void): () => void;
  say(text: string, about?: string): void;
  note(text: string, about?: string): void;
  direct(text: string): void;
  undelivered(): readonly PendingSpeech[];
  keepAwake?(held: boolean): void;
  close(): Promise<void>;
}

export interface VoiceLine {
  open(input: OpenVoiceLineInput): Promise<OpenLine>;
  closeSession?(sessionId: string, apiKey: string): Promise<void>;
}

export class VoiceLineError extends Error {
  constructor(
    readonly code: VoiceCallErrorCode,
    message: string,
    readonly status: 400 | 402 | 409 | 429 | 502 = 502,
  ) {
    super(message);
    this.name = "VoiceLineError";
  }
}
