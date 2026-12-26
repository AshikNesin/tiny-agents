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
  | "OPENAI_ERROR";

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
  providerId: string | null;
  voice: VoiceCallVoice;
  speechEagerness: SpeechEagerness;
  dailyLimitUsd: number;
  approveByVoice: boolean;
}

export interface VoiceCallSettingsData {
  settings: VoiceCallSettings;
  accounts: VoiceCallAccountOption[];
  spentTodayUsd: number;
  activeCall: { callId: string; botId: string; botName: string } | null;
}

export interface SaveVoiceCallSettingsBody {
  enabled: boolean;
  providerId: string | null;
  voice: VoiceCallVoice;
  speechEagerness: SpeechEagerness;
  dailyLimitUsd: number;
  approveByVoice: boolean;
}

export interface StartCallBody {
  botId: string;
  offer: string;
  replaceCurrent?: boolean;
}

export interface StartCallResult {
  callId: string;
  botId: string;
  botName: string;
  answer: string;
  startedAt: number;
}

export interface RedialCallBody {
  callId: string;
  offer: string;
}

export interface RedialCallResult {
  callId: string;
  answer: string;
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
  start: endpoint<StartCallResult, StartCallBody>()("post", "/calls/start"),
  redial: endpoint<RedialCallResult, RedialCallBody>()("post", "/calls/redial"),
  hangUp: endpoint<HangUpCallResult, HangUpCallBody>()("post", "/calls/hang-up"),
};

export const callStreams = {
  state: stream<CallStreamEvent>()("/calls/stream"),
};
