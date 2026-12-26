import { create } from "zustand";
import { toast } from "sonner";
import { ApiError } from "@groot/shell/lib/api";
import { errorMessage } from "../../../client/lib/errors";
import { subscribeSse, type SseConnection } from "../../../client/lib/sse";
import type { VoiceCallStatus } from "../../../shared/machines/voice-call";
import {
  callStreams,
  type CallCaptionLine,
  type CallStreamEvent,
  type VoiceCallErrorCode,
} from "../contract";
import { callsApi } from "./calls-api";

const ICE_GATHER_TIMEOUT_MS = 1_500;
const STREAM_LOST_HANGUP_MS = 30_000;
const MAX_CAPTIONS = 100;

interface CallTargetBot {
  id: string;
  name: string;
}

interface SwitchCallPrompt {
  target: CallTargetBot;
  currentBotName: string;
}

export interface CallSessionState {
  phase: "idle" | "connecting" | "live";
  callId: string | null;
  botId: string | null;
  botName: string | null;
  status: VoiceCallStatus | null;
  startedAt: number | null;
  activity: string | null;
  muted: boolean;
  captionsOpen: boolean;
  captions: CallCaptionLine[];
  warning: string | null;
  error: string | null;
  switchPrompt: SwitchCallPrompt | null;
  startCall: (bot: CallTargetBot, options?: { replaceCurrent?: boolean }) => Promise<void>;
  confirmSwitchCall: () => Promise<void>;
  dismissSwitchPrompt: () => void;
  toggleMute: () => void;
  toggleCaptions: () => void;
  clearError: () => void;
  hangUp: () => Promise<void>;
}

interface MediaResources {
  pc: RTCPeerConnection | null;
  channel: RTCDataChannel | null;
  stream: MediaStream | null;
  audio: HTMLAudioElement | null;
  sse: SseConnection | null;
  streamLostTimer: ReturnType<typeof setTimeout> | null;
  attempt: number;
}

const media: MediaResources = {
  pc: null,
  channel: null,
  stream: null,
  audio: null,
  sse: null,
  streamLostTimer: null,
  attempt: 0,
};

function clearStreamLostTimer(): void {
  if (media.streamLostTimer !== null) {
    clearTimeout(media.streamLostTimer);
    media.streamLostTimer = null;
  }
}

function teardownMedia(): void {
  media.attempt += 1;
  clearStreamLostTimer();
  media.sse?.close();
  media.sse = null;
  try {
    if (media.channel?.readyState === "open") {
      media.channel.send(JSON.stringify({ type: "session.close" }));
    }
  } catch (error) {
    console.warn("Could not notify voice data channel on hang-up", error);
  }
  media.channel?.close();
  media.channel = null;
  media.pc?.close();
  media.pc = null;
  if (media.stream) {
    for (const track of media.stream.getTracks()) track.stop();
    media.stream = null;
  }
  if (media.audio) {
    media.audio.pause();
    media.audio.srcObject = null;
    media.audio = null;
  }
}

function micErrorMessage(error: unknown): string {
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

function startErrorMessage(error: unknown): { code?: VoiceCallErrorCode; message: string } {
  if (error instanceof ApiError) {
    const code = error.code as VoiceCallErrorCode | undefined;
    switch (code) {
      case "FEATURE_OFF":
        return { code, message: "Turn on Voice calls in Settings → Features." };
      case "NO_ACCOUNT":
        return {
          code,
          message: "Choose an OpenAI account in Settings → Features before starting a call.",
        };
      case "ACCOUNT_LOCKED":
        return {
          code,
          message: "Your saved OpenAI key was rejected or locked. Check Settings → Models.",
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

function mergeCaption(
  captions: readonly CallCaptionLine[],
  incoming: CallCaptionLine,
): CallCaptionLine[] {
  const index = captions.findIndex((line) => line.id === incoming.id);
  if (index >= 0) {
    const next = [...captions];
    next[index] = incoming;
    return next;
  }
  return [...captions, incoming].slice(-MAX_CAPTIONS);
}

function resetToIdle(note?: { error?: string | null }): void {
  teardownMedia();
  useCallSession.setState({
    phase: "idle",
    callId: null,
    botId: null,
    botName: null,
    status: null,
    startedAt: null,
    activity: null,
    muted: false,
    captions: [],
    warning: null,
    error: note?.error ?? null,
    switchPrompt: null,
  });
}

function endOnServer(callId: string): Promise<void> {
  return callsApi.hangUp({ body: { callId, reason: "owner_hangup" } }).then(
    () => undefined,
    (error: unknown) => console.warn("Could not tell the server the call ended", error),
  );
}

function attachStream(callId: string): void {
  media.sse?.close();
  media.sse = subscribeSse(callStreams.state, {
    forLife: true,
    keepWhileHidden: true,
    onOpen() {
      clearStreamLostTimer();
    },
    onDrop() {
      if (media.streamLostTimer !== null) return;
      media.streamLostTimer = setTimeout(() => {
        media.streamLostTimer = null;
        if (useCallSession.getState().callId === callId) {
          toast.error("Lost connection to the server. Ending the call.");
          resetToIdle({ error: "Lost connection to the server." });
        }
      }, STREAM_LOST_HANGUP_MS);
    },
    onRefused(status) {
      if (status === 401 || status === 403) {
        resetToIdle();
      }
    },
    onEvent(event: CallStreamEvent) {
      const state = useCallSession.getState();
      if (event.type === "snapshot") {
        if (!event.call) {
          if (state.callId === callId) resetToIdle();
          return;
        }
        if (event.call.callId !== callId) return;
        useCallSession.setState({
          phase: "live",
          status: event.call.status,
          activity: event.call.activity,
          captions: event.call.captions,
          warning: event.call.warning,
        });
        return;
      }
      if (event.type === "ping") return;
      if (event.type === "error") {
        useCallSession.setState({ warning: event.message });
        return;
      }
      if (event.callId !== callId) return;
      switch (event.type) {
        case "status":
          useCallSession.setState({ status: event.status });
          return;
        case "activity":
          useCallSession.setState({ activity: event.activity });
          return;
        case "caption":
          useCallSession.setState({ captions: mergeCaption(state.captions, event.line) });
          return;
        case "warning":
          useCallSession.setState({ warning: event.message });
          toast.warning(event.message);
          return;
        case "ended":
          if (event.reason !== "owner_hangup" && event.message) {
            toast(event.message);
          }
          resetToIdle();
          return;
      }
    },
  });
}

export const useCallSession = create<CallSessionState>((set, get) => ({
  phase: "idle",
  callId: null,
  botId: null,
  botName: null,
  status: null,
  startedAt: null,
  activity: null,
  muted: false,
  captionsOpen: false,
  captions: [],
  warning: null,
  error: null,
  switchPrompt: null,

  async startCall(bot, options) {
    const current = get();
    if (current.phase !== "idle" && !options?.replaceCurrent) {
      if (current.botId === bot.id) return;
      set({
        switchPrompt: {
          target: bot,
          currentBotName: current.botName ?? "another bot",
        },
      });
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const message = "This browser does not support microphone access for voice calls.";
      set({ error: message });
      toast.error(message);
      return;
    }
    if (typeof RTCPeerConnection === "undefined") {
      const message = "This browser does not support WebRTC voice calls.";
      set({ error: message });
      toast.error(message);
      return;
    }

    if (options?.replaceCurrent && current.phase !== "idle") {
      await get().hangUp();
    }

    set({
      phase: "connecting",
      botId: bot.id,
      botName: bot.name,
      status: "connecting",
      activity: "Connecting…",
      warning: null,
      error: null,
      switchPrompt: null,
    });

    media.attempt += 1;
    const attempt = media.attempt;
    const cancelled = () => media.attempt !== attempt;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (error) {
      if (cancelled()) return;
      const message = micErrorMessage(error);
      resetToIdle({ error: message });
      toast.error(message);
      return;
    }

    if (cancelled()) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    const pc = new RTCPeerConnection();
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== "failed" || media.pc !== pc) return;
      const message = "The voice connection dropped. Call again to carry on.";
      toast.error(message);
      void get()
        .hangUp()
        .then(() => {
          if (get().phase === "idle") set({ error: message });
        });
    };
    media.stream = stream;
    media.pc = pc;

    for (const track of stream.getAudioTracks()) {
      pc.addTrack(track, stream);
    }

    const audio = new Audio();
    audio.autoplay = true;
    media.audio = audio;
    pc.ontrack = (event) => {
      const [remote] = event.streams;
      if (remote) {
        audio.srcObject = remote;
        void audio.play().catch((playError: unknown) => {
          console.warn("Could not start remote call audio playback", playError);
        });
      }
    };

    const channel = pc.createDataChannel("oai-events");
    media.channel = channel;

    let offerSdp: string;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc);
      offerSdp = pc.localDescription?.sdp ?? offer.sdp ?? "";
      if (!offerSdp) throw new Error("Could not build a WebRTC offer.");
    } catch (error) {
      if (cancelled()) return;
      const message = errorMessage(error, "Could not prepare the voice connection.");
      resetToIdle({ error: message });
      toast.error(message);
      return;
    }

    if (cancelled()) return;

    let startedCallId: string | null = null;
    try {
      const started = await callsApi.start({
        body: {
          botId: bot.id,
          offer: offerSdp,
          ...(options?.replaceCurrent ? { replaceCurrent: true } : {}),
        },
      });
      if (cancelled()) {
        await endOnServer(started.callId);
        return;
      }
      startedCallId = started.callId;
      await pc.setRemoteDescription({ type: "answer", sdp: started.answer });
      if (cancelled()) {
        await endOnServer(started.callId);
        return;
      }
      set({
        phase: "live",
        callId: started.callId,
        botId: started.botId,
        botName: started.botName,
        status: "live",
        startedAt: started.startedAt,
        activity: null,
        muted: false,
        captions: [],
        warning: null,
        error: null,
      });
      attachStream(started.callId);
    } catch (error) {
      if (startedCallId !== null) void endOnServer(startedCallId);
      if (cancelled()) return;
      const mapped = startErrorMessage(error);
      if (mapped.code === "ALREADY_ON_CALL" && !options?.replaceCurrent) {
        teardownMedia();
        set({
          phase: "idle",
          status: null,
          activity: null,
          switchPrompt: {
            target: bot,
            currentBotName: "your current call",
          },
        });
        return;
      }
      resetToIdle({ error: mapped.message });
      toast.error(mapped.message);
    }
  },

  async confirmSwitchCall() {
    const prompt = get().switchPrompt;
    if (!prompt) return;
    set({ switchPrompt: null });
    await get().startCall(prompt.target, { replaceCurrent: true });
  },

  dismissSwitchPrompt() {
    set({ switchPrompt: null });
  },

  toggleMute() {
    const next = !get().muted;
    if (media.stream) {
      for (const track of media.stream.getAudioTracks()) {
        track.enabled = !next;
      }
    }
    set({ muted: next });
  },

  toggleCaptions() {
    set((state) => ({ captionsOpen: !state.captionsOpen }));
  },

  clearError() {
    set({ error: null });
  },

  async hangUp() {
    const callId = get().callId;
    resetToIdle();
    if (callId) await endOnServer(callId);
  },
}));

export function resetCallSessionForTests(): void {
  resetToIdle();
  useCallSession.setState({ captionsOpen: false });
}
