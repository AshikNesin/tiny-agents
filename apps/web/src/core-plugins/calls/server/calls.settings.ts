import { randomBytes } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { errorText, parseJson, schemaFor } from "@tiny-agents/std";
import type { PinnedFetch } from "@tiny-agents/agent/node";
import { Boom, HttpError } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { app } from "../../../server/app-root";
import { db, kv, providers, vaultItems } from "../../../server/db";
import { providerHost, vaultCredentials } from "../../../server/api/models/models.config";
import { guardedFetch } from "../../../server/api/models/models.fetch";
import { createAppCredential, deleteItemRow } from "../../../server/api/vault/vault.admin.service";
import {
  forgetAppCredential,
  resolveProviderSecret,
} from "../../../server/api/vault/vault.service";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import {
  DEEPGRAM_THINK_PRESETS,
  DEEPGRAM_VOICES,
  DEFAULT_APPROVE_BY_VOICE,
  DEFAULT_DAILY_LIMIT_USD,
  DEFAULT_DEEPGRAM_THINK,
  DEFAULT_SPEECH_EAGERNESS,
  DEFAULT_SPEECH_SPEED,
  DEFAULT_VOICE_CALL_VOICE,
  LOCAL_VOICES,
  SPEECH_EAGERNESS_VALUES,
  SPEECH_SPEEDS,
  VOICE_CALL_PROVIDERS,
  VOICE_CALL_VOICES,
  type SaveVoiceCallSettingsBody,
  type VoiceCallAccountOption,
  type VoiceCallProvider,
  type VoiceCallSettings,
} from "../contract";
import { readSpentTodayUsd } from "./calls.store";

const SETTINGS_KEY = "CALLS:settings";
const DEEPGRAM_KEY_REF = "CALLS:deepgram-key";
const OPENAI_HOST = "api.openai.com";
const DEEPGRAM_HOST = "api.deepgram.com";
const DEEPGRAM_AUTH_URL = `https://${DEEPGRAM_HOST}/v1/auth/token`;

const MIN_DAILY_LIMIT_USD = 0.5;
const MAX_DAILY_LIMIT_USD = 500;

export interface VoiceProviderRates {
  readonly activePerSecond: number;
  readonly standbyPerSecond: number;
}

export const VOICE_PROVIDER_RATES: Readonly<Record<VoiceCallProvider, VoiceProviderRates>> = {
  openai: { activePerSecond: 0.05 / 60, standbyPerSecond: 0.02 / 60 },
  deepgram: { activePerSecond: 0.075 / 60, standbyPerSecond: 0 },
  local: { activePerSecond: 0, standbyPerSecond: 0 },
};

const PROVIDER_VOICES: Readonly<
  Record<VoiceCallProvider, { readonly name: string; readonly voices: readonly string[] }>
> = {
  openai: { name: "GPT-Live", voices: VOICE_CALL_VOICES },
  deepgram: { name: "Deepgram", voices: DEEPGRAM_VOICES },
  local: { name: "local", voices: LOCAL_VOICES },
};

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

const deepgramKeyRefSchema = z.object({ handle: z.string().min(1), hint: z.string().min(1) });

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

export function saveCallSettings(input: SaveVoiceCallSettingsBody): VoiceCallSettings {
  const provider = input.provider;
  if (provider === "openai") {
    const eligible = eligibleOpenAiAccounts();
    if (input.providerId !== null && !eligible.some((account) => account.id === input.providerId)) {
      throw Boom.badRequest(
        "Choose an enabled OpenAI account on api.openai.com with a saved API key.",
      );
    }
  }
  const { name, voices } = PROVIDER_VOICES[provider];
  if (!voices.includes(input.voice)) {
    throw Boom.badRequest(`Choose one of the ${name} voices.`);
  }
  if (
    provider === "deepgram" &&
    !DEEPGRAM_THINK_PRESETS.some((preset) => preset.id === input.thinkModel)
  ) {
    throw Boom.badRequest("Choose one of the Deepgram reasoning models.");
  }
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

const keyRefRow = () =>
  db.select({ value: kv.value }).from(kv).where(eq(kv.key, DEEPGRAM_KEY_REF)).get();

export interface DeepgramKeyRef {
  handle: string;
  hint: string;
}

export function readDeepgramKeyRef(): DeepgramKeyRef | null {
  const row = keyRefRow();
  if (!row) return null;
  try {
    return parseJson("Deepgram key reference", row.value, deepgramKeyRefSchema);
  } catch {
    return null;
  }
}

function keyHint(key: string): string {
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

async function verifyDeepgramKey(apiKey: string, send?: PinnedFetch): Promise<void> {
  let response: Response;
  try {
    response = await guardedFetch(
      DEEPGRAM_AUTH_URL,
      { method: "GET", headers: { Authorization: `Token ${apiKey}` } },
      { allowPrivateNetwork: false, ...(send ? { send } : {}) },
    );
  } catch (error) {
    throw new HttpError(
      502,
      `Could not reach Deepgram to check the key: ${errorText(error).slice(0, 160)}`,
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw Boom.badRequest("Deepgram rejected that API key.");
  }
  if (!response.ok) {
    throw new HttpError(502, `Deepgram could not check the key (HTTP ${response.status}).`);
  }
}

const VERIFIER_KEY = "calls.deepgramKeyVerifier";

export function setDeepgramKeyVerifierForTests(
  verifier: ((apiKey: string) => Promise<void>) | null,
): void {
  if (verifier) app().pluginState.set(VERIFIER_KEY, verifier);
  else app().pluginState.delete(VERIFIER_KEY);
}

function deepgramKeyVerifier(): (apiKey: string) => Promise<void> {
  return (
    (app().pluginState.get(VERIFIER_KEY) as ((apiKey: string) => Promise<void>) | undefined) ??
    verifyDeepgramKey
  );
}

export async function saveDeepgramKey(apiKey: string): Promise<DeepgramKeyRef> {
  const key = apiKey.trim();
  if (key.length < 10 || key.length > 200) {
    throw Boom.badRequest("Enter a Deepgram API key.");
  }
  await deepgramKeyVerifier()(key);
  const previous = readDeepgramKeyRef();
  const handle = `calls-deepgram-${randomBytes(4).toString("hex")}`;
  const row = await createAppCredential({
    handle,
    label: "Voice calls: Deepgram",
    value: key,
    hosts: [DEEPGRAM_HOST],
    inject: { as: "header", name: "Authorization", format: "Token {value}" },
  });
  if (previous) {
    forgetAppCredential(previous.handle);
    const old = db.select().from(vaultItems).where(eq(vaultItems.handle, previous.handle)).get();
    if (old) await deleteItemRow(old, { purge: true });
  }
  const ref = { handle: row.handle, hint: keyHint(key) };
  db.insert(kv)
    .values({ key: DEEPGRAM_KEY_REF, value: JSON.stringify(ref), expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value: JSON.stringify(ref), expiresAt: null } })
    .run();
  return ref;
}

export async function deleteDeepgramKey(): Promise<void> {
  const previous = readDeepgramKeyRef();
  db.delete(kv).where(eq(kv.key, DEEPGRAM_KEY_REF)).run();
  if (!previous) return;
  forgetAppCredential(previous.handle);
  const old = db.select().from(vaultItems).where(eq(vaultItems.handle, previous.handle)).get();
  if (old) await deleteItemRow(old, { purge: true });
}

export async function resolveDeepgramCallKey(
  resolve: (handle: string) => Promise<string> = (handle) =>
    resolveProviderSecret(handle, { providerName: "Deepgram voice calls", host: DEEPGRAM_HOST }),
): Promise<string | undefined> {
  const ref = readDeepgramKeyRef();
  if (!ref) return undefined;
  try {
    return await resolve(ref.handle);
  } catch (error) {
    logger.warn({ error }, "Calls: Deepgram key unavailable");
    return undefined;
  }
}

export function callCostUsd(
  activeSeconds: number,
  standbySeconds = 0,
  provider: VoiceCallProvider = "openai",
): number {
  const rates = VOICE_PROVIDER_RATES[provider];
  const raw =
    Math.max(0, activeSeconds) * rates.activePerSecond +
    Math.max(0, standbySeconds) * rates.standbyPerSecond;
  return Math.round(raw * 10_000) / 10_000;
}

export function dailyLimitReached(
  provider: VoiceCallProvider,
  spentUsd: number,
  limitUsd: number,
): boolean {
  return VOICE_PROVIDER_RATES[provider].activePerSecond > 0 && spentUsd >= limitUsd;
}

export function spentTodayUsd(timeZone = ownerTimeZone(), now = Date.now()): number {
  return readSpentTodayUsd(timeZone, now);
}
