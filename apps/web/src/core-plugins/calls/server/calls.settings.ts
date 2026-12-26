import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";
import { asc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { parseJson, schemaFor } from "@tiny-agents/std";
import { Boom } from "@groot/core/errors";
import { db, kv, providers, voiceCalls } from "../../../server/db";
import { providerHost, vaultCredentials } from "../../../server/api/models/models.config";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import {
  DEFAULT_DAILY_LIMIT_USD,
  DEFAULT_SPEECH_EAGERNESS,
  DEFAULT_VOICE_CALL_VOICE,
  SPEECH_EAGERNESS_VALUES,
  VOICE_CALL_VOICES,
  type SaveVoiceCallSettingsBody,
  type VoiceCallAccountOption,
  type VoiceCallSettings,
} from "../contract";

dayjs.extend(utc);
dayjs.extend(timezone);

const SETTINGS_KEY = "CALLS:settings";
const OPENAI_HOST = "api.openai.com";

const ACTIVE_RATE_PER_SECOND = 0.05 / 60;
const STANDBY_RATE_PER_SECOND = 0.02 / 60;
const MIN_DAILY_LIMIT_USD = 0.5;
const MAX_DAILY_LIMIT_USD = 500;

const voiceCallSettingsSchema = schemaFor<VoiceCallSettings>()(
  z.object({
    providerId: z.string().min(1).nullable(),
    voice: z.enum(VOICE_CALL_VOICES),
    speechEagerness: z.enum(SPEECH_EAGERNESS_VALUES),
    dailyLimitUsd: z.number().min(MIN_DAILY_LIMIT_USD).max(MAX_DAILY_LIMIT_USD),
  }),
);

export const saveVoiceCallSettingsSchema = schemaFor<SaveVoiceCallSettingsBody>()(
  z.object({
    providerId: z.string().min(1).nullable(),
    voice: z.enum(VOICE_CALL_VOICES),
    speechEagerness: z.enum(SPEECH_EAGERNESS_VALUES),
    dailyLimitUsd: z.number().min(MIN_DAILY_LIMIT_USD).max(MAX_DAILY_LIMIT_USD),
  }),
);

const DEFAULT_SETTINGS: VoiceCallSettings = {
  providerId: null,
  voice: DEFAULT_VOICE_CALL_VOICE,
  speechEagerness: DEFAULT_SPEECH_EAGERNESS,
  dailyLimitUsd: DEFAULT_DAILY_LIMIT_USD,
};

export function eligibleOpenAiAccounts(): VoiceCallAccountOption[] {
  const rows = db.select().from(providers).orderBy(asc(providers.name)).all();
  return rows
    .filter(
      (row) =>
        row.enabled &&
        row.credentialItemId !== null &&
        providerHost(row)?.toLowerCase() === OPENAI_HOST,
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
    }));
}

export function readCallSettings(): VoiceCallSettings {
  const row = db.select({ value: kv.value }).from(kv).where(eq(kv.key, SETTINGS_KEY)).get();
  if (!row) return { ...DEFAULT_SETTINGS };
  try {
    return parseJson("Voice call settings", row.value, voiceCallSettingsSchema);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveCallSettings(input: SaveVoiceCallSettingsBody): VoiceCallSettings {
  const eligible = eligibleOpenAiAccounts();
  if (input.providerId !== null && !eligible.some((account) => account.id === input.providerId)) {
    throw Boom.badRequest(
      "Choose an enabled OpenAI account on api.openai.com with a saved API key.",
    );
  }
  const next: VoiceCallSettings = {
    providerId: input.providerId,
    voice: input.voice,
    speechEagerness: input.speechEagerness,
    dailyLimitUsd: Math.round(input.dailyLimitUsd * 100) / 100,
  };
  const value = JSON.stringify(next);
  db.insert(kv)
    .values({ key: SETTINGS_KEY, value, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value, expiresAt: null } })
    .run();
  return next;
}

export function chosenOpenAiAccountId(
  settings: VoiceCallSettings,
  accounts: readonly VoiceCallAccountOption[] = eligibleOpenAiAccounts(),
): string | null {
  if (settings.providerId) {
    return accounts.some((account) => account.id === settings.providerId)
      ? settings.providerId
      : null;
  }
  return accounts.length === 1 ? accounts[0]!.id : null;
}

export async function resolveOpenAiCallKey(
  providerId: string,
  resolve: (id: string) => Promise<string | undefined> = vaultCredentials.resolve,
): Promise<string | undefined> {
  const accounts = eligibleOpenAiAccounts();
  if (!accounts.some((account) => account.id === providerId)) return undefined;
  return resolve(providerId);
}

export function callCostUsd(activeSeconds: number, standbySeconds = 0): number {
  const raw =
    Math.max(0, activeSeconds) * ACTIVE_RATE_PER_SECOND +
    Math.max(0, standbySeconds) * STANDBY_RATE_PER_SECOND;
  return Math.round(raw * 10_000) / 10_000;
}

export function spentTodayUsd(timeZone = ownerTimeZone(), now = Date.now()): number {
  const start = dayjs(now).tz(timeZone).startOf("day").toDate();
  const rows = db
    .select({ costUsd: voiceCalls.costUsd })
    .from(voiceCalls)
    .where(gte(voiceCalls.startedAt, start))
    .all();
  const total = rows.reduce((sum, row) => sum + (row.costUsd || 0), 0);
  return Math.round(total * 10_000) / 10_000;
}
