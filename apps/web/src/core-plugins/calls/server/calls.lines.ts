import type { VoiceCallProvider } from "../contract";
import type { ActiveCall } from "./calls.active";
import type { LineMedia, VoiceLine } from "./voice-line";

export type VoiceLines = { readonly openai: VoiceLine } & Partial<
  Readonly<Record<VoiceCallProvider, VoiceLine>>
>;

export function voiceLineFor(lines: VoiceLines, provider: VoiceCallProvider): VoiceLine {
  const line = lines[provider];
  if (!line) throw new Error(`This call controller has no ${provider} voice line.`);
  return line;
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
