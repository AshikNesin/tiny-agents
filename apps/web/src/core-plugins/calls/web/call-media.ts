import { ApiError } from "@groot/shell/lib/api";
import { errorMessage } from "../../../client/lib/errors";
import type { VoiceCallErrorCode } from "../contract";
import { attachDuckingMonitor } from "./audio-ducking";

const ICE_GATHER_TIMEOUT_MS = 1_500;

export function micErrorMessage(error: unknown): string {
  if (typeof DOMException !== "undefined" && error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return "Microphone permission was denied. Allow mic access in your browser and try again.";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "No microphone was found. Connect a microphone and try again.";
    }
    if (error.name === "NotReadableError") {
      return "Your microphone is busy in another app. Close it there and try again.";
    }
  }
  return "Could not open your microphone. Check browser permissions and try again.";
}

export function startErrorMessage(error: unknown): { code?: VoiceCallErrorCode; message: string } {
  if (error instanceof ApiError) {
    const code = error.code as VoiceCallErrorCode | undefined;
    switch (code) {
      case "FEATURE_OFF":
        return { code, message: "Turn on Voice calls in Settings → Features." };
      case "NO_ACCOUNT":
        return {
          code,
          message: "Add a voice provider key in Settings → Features before starting a call.",
        };
      case "ACCOUNT_LOCKED":
        return {
          code,
          message:
            "Your saved voice provider key was rejected or locked. Check Settings → Features and Settings → Models.",
        };
      case "NO_CREDIT":
        return {
          code,
          message:
            "Your OpenAI account is out of credit. Add billing credit on OpenAI and try again.",
        };
      case "RATE_LIMITED":
        return {
          code,
          message: "OpenAI rate limited voice calls. Wait a moment and try again.",
        };
      case "DAILY_LIMIT":
        return {
          code,
          message:
            "You reached your daily voice call spending limit. Raise it in Settings → Features.",
        };
      case "SHARED_BOT":
        return { code, message: "Voice calls are disabled on bots shared with guests." };
      case "ALREADY_ON_CALL":
        return { code, message: error.message || "You are already on a call." };
      default:
        return { code, message: errorMessage(error, "Could not start the voice call.") };
    }
  }
  return { message: errorMessage(error, "Could not start the voice call.") };
}

export function isPermanentRedialError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 401 || error.status === 403 || error.status === 404) return true;
  const code = error.code as VoiceCallErrorCode | undefined;
  return (
    code === "FEATURE_OFF" ||
    code === "DAILY_LIMIT" ||
    code === "NO_ACCOUNT" ||
    code === "ACCOUNT_LOCKED" ||
    code === "NO_CREDIT"
  );
}

async function waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (pc.iceGatheringState === "complete") finish();
    };
    const timer = setTimeout(finish, ICE_GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", onChange);
  });
}

export function applyMuteToStream(stream: MediaStream, muted: boolean): void {
  for (const track of stream.getAudioTracks()) {
    track.enabled = !muted;
  }
}

export async function openMicStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
}

export async function createPeerWithOffer(input: {
  stream: MediaStream;
  isMuted: () => boolean;
  onFailed: (pc: RTCPeerConnection) => void;
  onAudio: (audio: HTMLAudioElement) => void;
  onStopDucking: (stop: () => void) => void;
  onChannel: (channel: RTCDataChannel) => void;
  onLevels: (levels: { mic: number; bot: number }) => void;
  onAnalysers?: (analysers: { mic: AnalyserNode | null; bot: AnalyserNode | null }) => void;
}): Promise<{ pc: RTCPeerConnection; offerSdp: string }> {
  const pc = new RTCPeerConnection();
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed") input.onFailed(pc);
  };

  applyMuteToStream(input.stream, input.isMuted());
  for (const track of input.stream.getAudioTracks()) {
    pc.addTrack(track, input.stream);
  }

  const audio = new Audio();
  audio.autoplay = true;
  input.onAudio(audio);
  pc.ontrack = (event) => {
    const [remote] = event.streams;
    if (remote) {
      audio.srcObject = remote;
      input.onStopDucking(
        attachDuckingMonitor({
          micStream: input.stream,
          remoteStream: remote,
          audio,
          isMuted: input.isMuted,
          onLevels: input.onLevels,
          ...(input.onAnalysers ? { onAnalysers: input.onAnalysers } : {}),
        }),
      );
      void audio.play().catch((playError: unknown) => {
        console.warn("Could not start remote call audio playback", playError);
      });
    }
  };

  input.onChannel(pc.createDataChannel("oai-events"));
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc);
  const offerSdp = pc.localDescription?.sdp ?? offer.sdp ?? "";
  if (!offerSdp) throw new Error("Could not build a WebRTC offer.");
  return { pc, offerSdp };
}
