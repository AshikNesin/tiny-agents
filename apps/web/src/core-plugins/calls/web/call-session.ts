import { create } from "zustand";
import { toast } from "sonner";
import { ApiError } from "@groot/shell/lib/api";
import { botsApi } from "../../../client/lib/bots-api";
import { errorMessage } from "../../../client/lib/errors";
import { subscribeSse, type SseConnection } from "../../../client/lib/sse";
import {
  callStreams,
  type ActiveCallPrompt,
  type CallCaptionLine,
  type CallStreamEvent,
} from "../contract";
import type { VoiceCallStatus } from "../machine";
import { PLAYBACK_ACTIVE_THRESHOLD } from "./audio-ducking";
import type { CallMeters } from "./pill/levels";
import {
  applyMuteToStream,
  createPeerWithOffer,
  isPermanentRedialError,
  micErrorMessage,
  openMicStream,
  startErrorMessage,
} from "./call-media";
import { callsApi } from "./calls-api";

const STREAM_LOST_HANGUP_MS = 30_000;
const MAX_CAPTIONS = 100;
const DEFAULT_REDIAL_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

export type CallDisplayState =
  | "idle"
  | "connecting"
  | "listening"
  | "speaking"
  | "working"
  | "needs_you"
  | "standing_by"
  | "reconnecting";

export interface CallAudioLevels {
  readonly mic: number;
  readonly bot: number;
}

const liveAudioLevels: { mic: number; bot: number } = { mic: 0, bot: 0 };
const liveMeters: CallMeters = { mic: null, bot: null };

export function readCallAudioLevels(): CallAudioLevels {
  return liveAudioLevels;
}

export function readCallMeters(): CallMeters {
  return liveMeters;
}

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
  displayState: CallDisplayState;
  speaking: boolean;
  startedAt: number | null;
  activity: string | null;
  prompt: ActiveCallPrompt | null;
  muted: boolean;
  captionsOpen: boolean;
  captions: CallCaptionLine[];
  warning: string | null;
  error: string | null;
  switchPrompt: SwitchCallPrompt | null;
  startCall: (bot: CallTargetBot, options?: { replaceCurrent?: boolean }) => Promise<void>;
  resumeActiveCall: (active: { callId: string; botId: string; botName: string }) => Promise<void>;
  confirmSwitchCall: () => Promise<void>;
  dismissSwitchPrompt: () => void;
  approvePrompt: () => Promise<void>;
  denyPrompt: () => Promise<void>;
  toggleMute: () => void;
  toggleCaptions: () => void;
  clearError: () => void;
  hangUp: () => Promise<void>;
}

export function deriveCallDisplayState(input: {
  phase: CallSessionState["phase"];
  status: VoiceCallStatus | null;
  prompt: ActiveCallPrompt | null;
  activity: string | null;
  speaking: boolean;
}): CallDisplayState {
  if (input.phase === "idle") return "idle";
  if (input.phase === "connecting" || input.status === "connecting") return "connecting";
  if (input.status === "redialing") return "reconnecting";
  if (input.status === "asleep") return "standing_by";
  if (input.prompt !== null) return "needs_you";
  if (input.activity !== null) return "working";
  if (input.speaking) return "speaking";
  return "listening";
}

function patchCallSession(patch: Partial<CallSessionState>): void {
  useCallSession.setState((prev) => {
    const next = { ...prev, ...patch };
    return { ...patch, displayState: deriveCallDisplayState(next) };
  });
}

interface MediaResources {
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

const media: MediaResources = {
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

function clearStreamLostTimer(): void {
  if (media.streamLostTimer !== null) {
    clearTimeout(media.streamLostTimer);
    media.streamLostTimer = null;
  }
}

function clearRedialTimer(): void {
  if (media.redialTimer !== null) {
    clearTimeout(media.redialTimer);
    media.redialTimer = null;
  }
}

function teardownPeerOnly(sendClose: boolean): void {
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

function teardownMedia(): void {
  media.attempt += 1;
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
  const prevCallId = useCallSession.getState().callId;
  if (prevCallId) media.endedCallIds.add(prevCallId);
  teardownMedia();
  liveAudioLevels.mic = 0;
  liveAudioLevels.bot = 0;
  patchCallSession({
    phase: "idle",
    callId: null,
    botId: null,
    botName: null,
    status: null,
    speaking: false,
    startedAt: null,
    activity: null,
    prompt: null,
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

function buildOfferForCurrentStream(stream: MediaStream) {
  return createPeerWithOffer({
    stream,
    isMuted: () => useCallSession.getState().muted,
    onFailed: (pc) => {
      if (media.pc !== pc) return;
      const activeId = useCallSession.getState().callId;
      if (activeId) void runRedial(activeId);
    },
    onAudio: (audio) => {
      media.audio = audio;
    },
    onStopDucking: (stop) => {
      media.stopDucking?.();
      media.stopDucking = stop;
    },
    onChannel: (channel) => {
      media.channel = channel;
    },
    onAnalysers: (analysers) => {
      liveMeters.mic = analysers.mic;
      liveMeters.bot = analysers.bot;
    },
    onLevels: (levels) => {
      liveAudioLevels.mic = levels.mic;
      liveAudioLevels.bot = levels.bot;
      const speaking = levels.bot >= PLAYBACK_ACTIVE_THRESHOLD;
      if (useCallSession.getState().speaking !== speaking) {
        patchCallSession({ speaking });
      }
    },
  }).then((created) => {
    media.pc = created.pc;
    return created;
  });
}

async function waitBackoff(ms: number, cancelled: () => boolean): Promise<boolean> {
  if (ms <= 0) return !cancelled();
  return new Promise<boolean>((resolve) => {
    clearRedialTimer();
    media.redialTimer = setTimeout(() => {
      media.redialTimer = null;
      resolve(!cancelled());
    }, ms);
  });
}

async function runRedial(callId: string): Promise<void> {
  if (media.redialing) return;
  const attempt = media.attempt;
  const cancelled = () => media.attempt !== attempt || useCallSession.getState().callId !== callId;
  if (cancelled()) return;

  media.redialing = true;
  patchCallSession({ status: "redialing" });
  try {
    if (!media.stream) {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        resetToIdle({ error: "This browser does not support microphone access for voice calls." });
        return;
      }
      try {
        const freshStream = await openMicStream();
        if (cancelled()) {
          for (const track of freshStream.getTracks()) track.stop();
          return;
        }
        media.stream = freshStream;
      } catch (error) {
        if (cancelled()) return;
        resetToIdle({ error: micErrorMessage(error) });
        void endOnServer(callId);
        return;
      }
    }

    const delays = [0, ...media.redialBackoffMs];
    let lastError: unknown;
    for (let index = 0; index < delays.length; index++) {
      const waitMs = delays[index] ?? 0;
      if (waitMs > 0 && !(await waitBackoff(waitMs, cancelled))) return;
      if (cancelled()) return;
      if (useCallSession.getState().status === "live" && media.pc?.connectionState !== "failed") {
        return;
      }

      teardownPeerOnly(false);
      if (!media.stream) return;

      let pc: RTCPeerConnection;
      let offerSdp: string;
      try {
        const created = await buildOfferForCurrentStream(media.stream);
        pc = created.pc;
        offerSdp = created.offerSdp;
      } catch (error) {
        lastError = error;
        if (cancelled()) return;
        continue;
      }

      if (cancelled()) {
        pc.close();
        return;
      }

      try {
        const redialed = await callsApi.redial({ body: { callId, offer: offerSdp } });
        if (cancelled()) {
          pc.close();
          return;
        }
        await pc.setRemoteDescription({ type: "answer", sdp: redialed.answer });
        if (cancelled()) {
          pc.close();
          return;
        }
        patchCallSession({ phase: "live", status: "live", error: null });
        return;
      } catch (error) {
        lastError = error;
        if (cancelled()) return;
        if (isPermanentRedialError(error)) {
          const mapped = startErrorMessage(error);
          resetToIdle({
            error: error instanceof ApiError && error.status === 404 ? null : mapped.message,
          });
          return;
        }
      }
    }

    if (cancelled()) return;
    resetToIdle({ error: errorMessage(lastError, "Could not reconnect the voice call.") });
    void endOnServer(callId);
  } finally {
    media.redialing = false;
    clearRedialTimer();
  }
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
          resetToIdle({ error: "Lost connection to the server." });
        }
      }, STREAM_LOST_HANGUP_MS);
    },
    onRefused(status) {
      if (status === 401 || status === 403 || status === 409) {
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
        patchCallSession({
          phase: "live",
          botId: event.call.botId,
          botName: event.call.botName,
          startedAt: event.call.startedAt,
          status: event.call.status,
          activity: event.call.activity,
          prompt: event.call.prompt,
          captions: event.call.captions,
          warning: event.call.warning,
        });
        if (event.call.status === "redialing" && !media.redialing) {
          void runRedial(callId);
        }
        return;
      }
      if (event.type === "ping") return;
      if (event.type === "error") {
        patchCallSession({ warning: event.message });
        return;
      }
      if (event.callId !== callId) return;
      switch (event.type) {
        case "status":
          patchCallSession({ status: event.status });
          return;
        case "redial":
          patchCallSession({ status: "redialing" });
          void runRedial(callId);
          return;
        case "activity":
          patchCallSession({ activity: event.activity });
          return;
        case "prompt":
          patchCallSession({ prompt: event.prompt });
          return;
        case "caption":
          patchCallSession({ captions: mergeCaption(state.captions, event.line) });
          return;
        case "warning":
          patchCallSession({ warning: event.message });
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
  displayState: "idle",
  speaking: false,
  startedAt: null,
  activity: null,
  prompt: null,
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
      set({ error: "This browser does not support microphone access for voice calls." });
      return;
    }
    if (typeof RTCPeerConnection === "undefined") {
      set({ error: "This browser does not support WebRTC voice calls." });
      return;
    }

    if (options?.replaceCurrent && current.phase !== "idle") {
      await get().hangUp();
    }

    patchCallSession({
      phase: "connecting",
      botId: bot.id,
      botName: bot.name,
      status: "connecting",
      activity: null,
      prompt: null,
      warning: null,
      error: null,
      switchPrompt: null,
    });

    media.attempt += 1;
    const attempt = media.attempt;
    const cancelled = () => media.attempt !== attempt;

    let stream: MediaStream;
    try {
      stream = await openMicStream();
    } catch (error) {
      if (cancelled()) return;
      resetToIdle({ error: micErrorMessage(error) });
      return;
    }

    if (cancelled()) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }

    media.stream = stream;
    let pc: RTCPeerConnection;
    let offerSdp: string;
    try {
      const created = await buildOfferForCurrentStream(stream);
      pc = created.pc;
      offerSdp = created.offerSdp;
    } catch (error) {
      if (cancelled()) return;
      resetToIdle({ error: errorMessage(error, "Could not prepare the voice connection.") });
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
      media.endedCallIds.delete(started.callId);
      patchCallSession({
        phase: "live",
        callId: started.callId,
        botId: started.botId,
        botName: started.botName,
        status: "live",
        startedAt: started.startedAt,
        activity: null,
        prompt: null,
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
        patchCallSession({
          phase: "idle",
          status: null,
          activity: null,
          prompt: null,
          switchPrompt: {
            target: bot,
            currentBotName: "your current call",
          },
        });
        return;
      }
      resetToIdle({ error: mapped.message });
    }
  },

  async resumeActiveCall(active) {
    const current = get();
    if (current.phase !== "idle" || media.endedCallIds.has(active.callId)) return;
    if (typeof RTCPeerConnection === "undefined") return;
    media.attempt += 1;
    patchCallSession({
      phase: "live",
      callId: active.callId,
      botId: active.botId,
      botName: active.botName,
      status: "redialing",
      startedAt: Date.now(),
      activity: null,
      prompt: null,
      warning: null,
      error: null,
    });
    attachStream(active.callId);
    await runRedial(active.callId);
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

  async approvePrompt() {
    const { botId, prompt } = get();
    if (!botId || !prompt || prompt.kind !== "approval") return;
    await botsApi.decideApproval({
      params: { id: botId, taskId: String(prompt.taskId) },
      body: { decision: "approved" },
    });
  },

  async denyPrompt() {
    const { botId, prompt } = get();
    if (!botId || !prompt || prompt.kind !== "approval") return;
    await botsApi.decideApproval({
      params: { id: botId, taskId: String(prompt.taskId) },
      body: { decision: "denied" },
    });
  },

  toggleMute() {
    const next = !get().muted;
    if (media.stream) applyMuteToStream(media.stream, next);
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

export function resetCallSessionForTests(options?: { redialBackoffMs?: readonly number[] }): void {
  media.endedCallIds.clear();
  media.redialBackoffMs = options?.redialBackoffMs ?? DEFAULT_REDIAL_BACKOFF_MS;
  resetToIdle();
  media.endedCallIds.clear();
  useCallSession.setState({ captionsOpen: false });
}
