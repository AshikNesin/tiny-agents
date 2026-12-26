import type { SseConnection } from "../../../client/lib/sse";
import type { VoiceCallTransport } from "../contract";
import type { CallMeters } from "./pill/levels";
import type { RelayMedia } from "./call-ws-media";

export interface RelayOverrides {
  createSocket?: (url: string) => WebSocket;
  createContext?: () => AudioContext;
}

export interface MediaResources {
  transport: VoiceCallTransport;
  relay: RelayMedia | null;
  preroll: ArrayBuffer[];
  relayOverrides: RelayOverrides | null;
  pc: RTCPeerConnection | null;
  channel: RTCDataChannel | null;
  stream: MediaStream | null;
  audio: HTMLAudioElement | null;
  stopDucking: (() => void) | null;
  sse: SseConnection | null;
  streamLostTimer: ReturnType<typeof setTimeout> | null;
  redialTimer: ReturnType<typeof setTimeout> | null;
  redialing: boolean;
  redialBackoffMs: readonly number[];
  attempt: number;
  endedCallIds: Set<string>;
}

export const DEFAULT_REDIAL_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

export const media: MediaResources = {
  transport: "webrtc",
  relay: null,
  preroll: [],
  relayOverrides: null,
  pc: null,
  channel: null,
  stream: null,
  audio: null,
  stopDucking: null,
  sse: null,
  streamLostTimer: null,
  redialTimer: null,
  redialing: false,
  redialBackoffMs: DEFAULT_REDIAL_BACKOFF_MS,
  attempt: 0,
  endedCallIds: new Set(),
};

export const liveAudioLevels: { mic: number; bot: number } = { mic: 0, bot: 0 };
export const liveMeters: CallMeters = { mic: null, bot: null };

export function readCallAudioLevels(): { mic: number; bot: number } {
  return liveAudioLevels;
}

export function readCallMeters(): CallMeters {
  return liveMeters;
}

export function clearStreamLostTimer(): void {
  if (media.streamLostTimer !== null) {
    clearTimeout(media.streamLostTimer);
    media.streamLostTimer = null;
  }
}

export function clearRedialTimer(): void {
  if (media.redialTimer !== null) {
    clearTimeout(media.redialTimer);
    media.redialTimer = null;
  }
}

export function teardownPeerOnly(sendClose: boolean): void {
  media.relay?.close();
  media.relay = null;
  media.stopDucking?.();
  media.stopDucking = null;
  liveMeters.mic = null;
  liveMeters.bot = null;
  if (sendClose) {
    try {
      if (media.channel?.readyState === "open") {
        media.channel.send(JSON.stringify({ type: "session.close" }));
      }
    } catch (error) {
      console.warn("Could not notify voice data channel on hang-up", error);
    }
  }
  media.channel?.close();
  media.channel = null;
  if (media.pc) {
    media.pc.onconnectionstatechange = null;
    media.pc.ontrack = null;
    media.pc.close();
    media.pc = null;
  }
  if (media.audio) {
    media.audio.pause();
    media.audio.srcObject = null;
    media.audio = null;
  }
}

export function teardownMedia(): void {
  media.attempt += 1;
  media.preroll.length = 0;
  media.redialing = false;
  clearStreamLostTimer();
  clearRedialTimer();
  media.sse?.close();
  media.sse = null;
  teardownPeerOnly(true);
  if (media.stream) {
    for (const track of media.stream.getTracks()) track.stop();
    media.stream = null;
  }
}
