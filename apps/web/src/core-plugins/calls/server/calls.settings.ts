import { eq } from "drizzle-orm";
import { z } from "zod";
import { parseJson, schemaFor } from "@tiny-agents/std";
import { Boom } from "@groot/core/errors";
import { db, kv } from "../../../server/db";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import {
  DEEPGRAM_THINK_PRESETS,
  DEFAULT_APPROVE_BY_VOICE,
  DEFAULT_DAILY_LIMIT_USD,
  DEFAULT_DEEPGRAM_THINK,
  DEFAULT_SPEECH_EAGERNESS,
  DEFAULT_SPEECH_SPEED,
  DEFAULT_VOICE_CALL_VOICE,
  SPEECH_EAGERNESS_VALUES,
  SPEECH_SPEEDS,
  VOICE_CALL_PROVIDERS,
  VOICE_PROVIDERS,
  type SaveVoiceCallSettingsBody,
  type VoiceCallProvider,
  type VoiceCallSettings,
} from "../contract";
import { readSpentTodayUsd } from "./calls.store";
import { eligibleOpenAiAccounts } from "./providers/openai.account";

const SETTINGS_KEY = "CALLS:settings";

const MIN_DAILY_LIMIT_USD = 0.5;
const MAX_DAILY_LIMIT_USD = 500;

const voiceField = z.string().min(1);
const thinkField = z.string().min(1);
const speechSpeedField = z.literal(SPEECH_SPEEDS);

const voiceCallSettingsSchema = schemaFor<VoiceCallSettings>()(
  z.object({
    enabled: z.boolean(),
    provider: z.enum(VOICE_CALL_PROVIDERS).catch("openai"),
    providerId: z.string().min(1).nullable().catch(null),
    voice: voiceField.catch(DEFAULT_VOICE_CALL_VOICE),
    speechEagerness: z.enum(SPEECH_EAGERNESS_VALUES).catch(DEFAULT_SPEECH_EAGERNESS),
    thinkModel: thinkField.catch(DEFAULT_DEEPGRAM_THINK),
    speechSpeed: speechSpeedField.catch(DEFAULT_SPEECH_SPEED),
    dailyLimitUsd: z.number().min(MIN_DAILY_LIMIT_USD).max(MAX_DAILY_LIMIT_USD),
    approveByVoice: z.boolean(),
  }),
);

export const saveVoiceCallSettingsSchema = schemaFor<SaveVoiceCallSettingsBody>()(
  z.object({
    enabled: z.boolean(),
    provider: z.enum(VOICE_CALL_PROVIDERS),
    providerId: z.string().min(1).nullable(),
    voice: voiceField,
    speechEagerness: z.enum(SPEECH_EAGERNESS_VALUES),
    thinkModel: thinkField,
    speechSpeed: speechSpeedField,
    dailyLimitUsd: z.number().min(MIN_DAILY_LIMIT_USD).max(MAX_DAILY_LIMIT_USD),
    approveByVoice: z.boolean(),
  }),
);

const DEFAULT_SETTINGS: VoiceCallSettings = {
  enabled: false,
  provider: "openai",
  providerId: null,
  voice: DEFAULT_VOICE_CALL_VOICE,
  speechEagerness: DEFAULT_SPEECH_EAGERNESS,
  thinkModel: DEFAULT_DEEPGRAM_THINK,
  speechSpeed: DEFAULT_SPEECH_SPEED,
  dailyLimitUsd: DEFAULT_DAILY_LIMIT_USD,
  approveByVoice: DEFAULT_APPROVE_BY_VOICE,
};

function writeSettings(next: VoiceCallSettings): void {
  const value = JSON.stringify(next);
  db.insert(kv)
    .values({ key: SETTINGS_KEY, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
}

const RETIRED_DEEPGRAM_THINK_MODELS: Readonly<Record<string, string>> = {
  "open_ai/gpt-5-mini": "open_ai/gpt-5.4-mini",
  "open_ai/gpt-6-luna": "open_ai/gpt-5.4-mini",
  "anthropic/claude-3-5-haiku-latest": "anthropic/claude-haiku-4-5",
  "google/gemini-2.5-flash": "google/gemini-2.5-flash-lite",
};

function normalizeDeepgramThinkModel(id: string): string {
  const mapped = RETIRED_DEEPGRAM_THINK_MODELS[id] ?? id;
  return DEEPGRAM_THINK_PRESETS.some((preset) => preset.id === mapped)
    ? mapped
    : DEFAULT_DEEPGRAM_THINK;
}

export function readCallSettings(): VoiceCallSettings {
  const row = db.select({ value: kv.value }).from(kv).where(eq(kv.key, SETTINGS_KEY)).get();
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = parseJson("Voice call settings", row.value, voiceCallSettingsSchema);
    return { ...parsed, thinkModel: normalizeDeepgramThinkModel(parsed.thinkModel) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function callsEnabled(): boolean {
  return readCallSettings().enabled;
}

const SETTINGS_CHECKS: Readonly<
  Record<VoiceCallProvider, (input: SaveVoiceCallSettingsBody) => void>
> = {
  openai(input) {
    const eligible = eligibleOpenAiAccounts();
    if (input.providerId !== null && !eligible.some((account) => account.id === input.providerId)) {
      throw Boom.badRequest(
        "Choose an enabled OpenAI account on api.openai.com with a saved API key.",
      );
    }
  },
  deepgram(input) {
    if (!DEEPGRAM_THINK_PRESETS.some((preset) => preset.id === input.thinkModel)) {
      throw Boom.badRequest("Choose one of the Deepgram reasoning models.");
    }
  },
  local() {},
};

export function saveCallSettings(input: SaveVoiceCallSettingsBody): VoiceCallSettings {
  const provider = input.provider;
  const { label, voices } = VOICE_PROVIDERS[provider];
  if (!voices.includes(input.voice)) {
    throw Boom.badRequest(`Choose one of the voices for ${label}.`);
  }
  SETTINGS_CHECKS[provider](input);
  const next: VoiceCallSettings = {
    enabled: input.enabled,
    provider,
    providerId: provider === "openai" ? input.providerId : null,
    voice: input.voice,
    speechEagerness: input.speechEagerness,
    thinkModel: input.thinkModel,
    speechSpeed: input.speechSpeed,
    dailyLimitUsd: Math.round(input.dailyLimitUsd * 100) / 100,
    approveByVoice: input.approveByVoice,
  };
  writeSettings(next);
  return next;
}

export function spentTodayUsd(timeZone = ownerTimeZone(), now = Date.now()): number {
  return readSpentTodayUsd(timeZone, now);
}
