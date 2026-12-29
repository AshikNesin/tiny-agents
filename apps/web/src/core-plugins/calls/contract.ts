import { endpoint, stream } from "../../shared/api/endpoint";
import type { VoiceCallStatus } from "./machine";

export const VOICE_CALL_VOICES = [
  "marin",
  "gleam",
  "meridian",
  "delta",
  "cinder",
  "aabha",
  "nira",
  "halo",
  "vesper",
  "willow",
  "stone",
  "pearl",
  "quartz",
  "ripple",
  "beacon",
] as const;

export type VoiceCallVoice = (typeof VOICE_CALL_VOICES)[number];

export const VOICE_CALL_PROVIDERS = ["openai", "deepgram", "pi-speech"] as const;

export type VoiceCallProvider = (typeof VOICE_CALL_PROVIDERS)[number];

export const PI_SPEECH_VOICES = [
  "supertonic-F1",
  "supertonic-F2",
  "supertonic-F3",
  "supertonic-F4",
  "supertonic-F5",
  "supertonic-M1",
  "supertonic-M2",
  "supertonic-M3",
  "supertonic-M4",
  "supertonic-M5",
] as const;

export type PiSpeechVoice = (typeof PI_SPEECH_VOICES)[number];

export const DEFAULT_PI_SPEECH_VOICE: PiSpeechVoice = "supertonic-F1";

export const SPEECH_SPEEDS = [0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5] as const;

export type SpeechSpeed = (typeof SPEECH_SPEEDS)[number];

export const DEFAULT_SPEECH_SPEED: SpeechSpeed = 1;

export const DEEPGRAM_VOICES = [
  "flux-kit-en",
  "flux-alexis-en",
  "flux-claire-en",
  "flux-hannah-en",
  "flux-maya-en",
  "flux-sienna-en",
  "flux-jack-en",
  "flux-colin-en",
  "flux-leon-en",
  "flux-marcus-en",
  "flux-bruce-en",
  "flux-declan-en",
  "flux-dennis-en",
  "flux-douglas-en",
  "flux-omar-en",
  "flux-paige-en",
  "flux-renee-en",
  "flux-tara-en",
  "flux-thandi-en",
  "flux-deepa-en",
  "flux-priya-en",
  "flux-riya-en",
  "flux-rajesh-en",
  "flux-harpreet-en",
  "flux-madhura-en",
  "flux-nandini-en",
  "flux-saima-en",
  "flux-zeynep-en",
  "flux-katya-en",
  "flux-ingrid-en",
  "flux-klara-en",
  "flux-selma-en",
  "flux-hao-en",
  "flux-jiayi-en",
  "flux-yue-en",
  "flux-sora-en",
  "flux-hoa-en",
  "flux-siya-en",
  "flux-mbali-en",
  "flux-tobi-en",
  "aura-2-andromeda-en",
  "aura-2-asteria-en",
  "aura-2-athena-en",
  "aura-2-luna-en",
  "aura-2-apollo-en",
  "aura-2-orion-en",
  "aura-2-zeus-en",
  "aura-2-atlas-en",
] as const;

export type DeepgramVoice = (typeof DEEPGRAM_VOICES)[number];

export const DEFAULT_DEEPGRAM_VOICE: DeepgramVoice = "flux-kit-en";

export const DEEPGRAM_THINK_PRESETS = [
  {
    id: "open_ai/gpt-5.4-mini",
    label: "OpenAI gpt-5.4-mini (through Deepgram)",
    provider: { type: "open_ai", model: "gpt-5.4-mini" },
  },
  {
    id: "open_ai/gpt-4.1-mini",
    label: "OpenAI gpt-4.1-mini (through Deepgram)",
    provider: { type: "open_ai", model: "gpt-4.1-mini" },
  },
  {
    id: "anthropic/claude-haiku-4-5",
    label: "Anthropic Claude Haiku 4.5 (through Deepgram)",
    provider: { type: "anthropic", model: "claude-haiku-4-5" },
  },
  {
    id: "google/gemini-2.5-flash-lite",
    label: "Google Gemini 2.5 Flash Lite (through Deepgram)",
    provider: { type: "google", model: "gemini-2.5-flash-lite" },
  },
  {
    id: "deepgram/think-fast",
    label: "Deepgram think-fast (early access)",
    provider: { type: "deepgram", model: "think-fast" },
  },
] as const;

export type DeepgramThinkPreset = (typeof DEEPGRAM_THINK_PRESETS)[number];

export const DEFAULT_DEEPGRAM_THINK: DeepgramThinkPreset["id"] = "open_ai/gpt-5.4-mini";

export type VoiceCallTransport = "webrtc" | "ws";

export const VOICE_PROVIDER_TRANSPORT: Readonly<Record<VoiceCallProvider, VoiceCallTransport>> = {
  openai: "webrtc",
  deepgram: "ws",
  "pi-speech": "ws",
};

export const VOICE_RELAY_SAMPLE_RATE = 24_000;

export const CALLS_WS_PATH = "/api/v1/calls/ws";

export const SPEECH_EAGERNESS_VALUES = ["low", "medium", "high"] as const;

export type SpeechEagerness = (typeof SPEECH_EAGERNESS_VALUES)[number];

export const DEFAULT_VOICE_CALL_VOICE: VoiceCallVoice = "marin";
export const DEFAULT_SPEECH_EAGERNESS: SpeechEagerness = "medium";
export const DEFAULT_DAILY_LIMIT_USD = 5;
export const DEFAULT_APPROVE_BY_VOICE = true;

export type VoiceCallEndReason =
  | "owner_hangup"
  | "idle"
  | "page_gone"
  | "signed_out"
  | "daily_limit"
  | "feature_disabled"
  | "redial_failed"
  | "line_closed"
  | "line_error"
  | "server_restart"
  | "bot_deleted";

export type VoiceCallErrorCode =
  | "FEATURE_OFF"
  | "NO_ACCOUNT"
  | "ACCOUNT_LOCKED"
  | "NO_CREDIT"
  | "RATE_LIMITED"
  | "DAILY_LIMIT"
  | "ALREADY_ON_CALL"
  | "SHARED_BOT"
  | "OPENAI_ERROR"
  | "DEEPGRAM_ERROR"
  | "PI_SPEECH_ERROR";

export interface CallCaptionLine {
  id: string;
  speaker: "owner" | "assistant";
  text: string;
  at: number;
}

export interface ActiveCallPrompt {
  kind: "approval" | "question";
  taskId: number;
  title: string;
  detail: string | null;
  voiceAllowed: boolean;
}

export interface ActiveCallSnapshot {
  callId: string;
  botId: string;
  botName: string;
  status: VoiceCallStatus;
  startedAt: number;
  activity: string | null;
  prompt: ActiveCallPrompt | null;
  captions: CallCaptionLine[];
  warning: string | null;
}

export type CallStreamEvent =
  | { type: "snapshot"; call: ActiveCallSnapshot | null }
  | { type: "status"; callId: string; status: VoiceCallStatus }
  | { type: "redial"; callId: string; attempt: number; reason: "dropped" | "wake" | "limit" }
  | { type: "activity"; callId: string; activity: string | null }
  | { type: "prompt"; callId: string; prompt: ActiveCallPrompt | null }
  | { type: "caption"; callId: string; line: CallCaptionLine }
  | { type: "warning"; callId: string; message: string }
  | { type: "ended"; callId: string; reason: VoiceCallEndReason; message: string | null }
  | { type: "ping" }
  | { type: "error"; message: string };

export interface VoiceCallAccountOption {
  id: string;
  name: string;
  status: string;
}

export interface VoiceCallSettings {
  enabled: boolean;
  provider: VoiceCallProvider;
  providerId: string | null;
  voice: string;
  speechEagerness: SpeechEagerness;
  thinkModel: string;
  speechSpeed: SpeechSpeed;
  dailyLimitUsd: number;
  approveByVoice: boolean;
}

export interface VoiceCallSettingsData {
  settings: VoiceCallSettings;
  accounts: VoiceCallAccountOption[];
  deepgramKeyHint: string | null;
  piSpeechUrl: string | null;
  spentTodayUsd: number;
  activeCall: ActiveCallSummary | null;
}

export interface SaveVoiceCallSettingsBody {
  enabled: boolean;
  provider: VoiceCallProvider;
  providerId: string | null;
  voice: string;
  speechEagerness: SpeechEagerness;
  thinkModel: string;
  speechSpeed: SpeechSpeed;
  dailyLimitUsd: number;
  approveByVoice: boolean;
}

export interface SaveDeepgramKeyBody {
  apiKey: string;
}

export interface SavePiSpeechServerBody {
  url: string;
  token: string;
}

export interface VoiceSampleBody {
  voice: PiSpeechVoice;
  speechSpeed: SpeechSpeed;
}

export interface VoiceSampleResult {
  wavBase64: string;
}

export interface ActiveCallSummary {
  callId: string;
  botId: string;
  botName: string;
  transport: VoiceCallTransport;
}

export interface StartCallBody {
  botId: string;
  offer?: string;
  replaceCurrent?: boolean;
}

export interface StartCallResult {
  callId: string;
  botId: string;
  botName: string;
  answer: string;
  transport: VoiceCallTransport;
  ticket: string | null;
  startedAt: number;
}

export interface RedialCallBody {
  callId: string;
  offer?: string;
  reason?: "wake";
}

export interface RedialCallResult {
  callId: string;
  answer: string;
  transport: VoiceCallTransport;
  ticket: string | null;
}

export interface HangUpCallBody {
  callId?: string;
  reason?: "owner_hangup";
}

export interface HangUpCallResult {
  ended: boolean;
  callId: string | null;
}

export const callEndpoints = {
  settings: endpoint<VoiceCallSettingsData>()("get", "/calls/settings"),
  saveSettings: endpoint<VoiceCallSettingsData, SaveVoiceCallSettingsBody>()(
    "put",
    "/calls/settings",
  ),
  saveDeepgramKey: endpoint<VoiceCallSettingsData, SaveDeepgramKeyBody>()(
    "put",
    "/calls/deepgram-key",
  ),
  deleteDeepgramKey: endpoint<VoiceCallSettingsData>()("delete", "/calls/deepgram-key"),
  savePiSpeechServer: endpoint<VoiceCallSettingsData, SavePiSpeechServerBody>()(
    "put",
    "/calls/pi-speech-server",
  ),
  deletePiSpeechServer: endpoint<VoiceCallSettingsData>()("delete", "/calls/pi-speech-server"),
  piSpeechSample: endpoint<VoiceSampleResult, VoiceSampleBody>()("post", "/calls/pi-speech-sample"),
  start: endpoint<StartCallResult, StartCallBody>()("post", "/calls/start"),
  redial: endpoint<RedialCallResult, RedialCallBody>()("post", "/calls/redial"),
  hangUp: endpoint<HangUpCallResult, HangUpCallBody>()("post", "/calls/hang-up"),
};

export const callStreams = {
  state: stream<CallStreamEvent>()("/calls/stream"),
};
