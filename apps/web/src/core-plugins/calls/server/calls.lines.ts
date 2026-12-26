import type { VoiceCallProvider, VoiceCallTransport } from "../contract";
import type { ActiveCall } from "./calls.active";
import type { LineMedia, VoiceLine } from "./voice-line";

export interface VoiceLines {
  readonly openai: VoiceLine;
  readonly deepgram?: VoiceLine;
}

export function transportForProvider(provider: VoiceCallProvider): VoiceCallTransport {
  return provider === "deepgram" ? "ws" : "webrtc";
}

export function voiceLineFor(lines: VoiceLines, provider: VoiceCallProvider): VoiceLine {
  return provider === "deepgram" ? (lines.deepgram ?? lines.openai) : lines.openai;
}

export function relayMediaFor(
  active: ActiveCall | null,
  userId: number,
  callId: string,
): { provider: VoiceCallProvider; media: LineMedia } | null {
  if (!active || active.ending || active.callId !== callId || active.userId !== userId) {
    return null;
  }
  if (!active.line.media) return null;
  return { provider: active.settings.provider, media: active.line.media };
}
