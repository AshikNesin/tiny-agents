import { randomUUID } from "node:crypto";
import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";
import { eq, like } from "drizzle-orm";
import { z } from "zod";
import { logger } from "@groot/core/logger";
import { parseJson } from "@tiny-agents/std";
import { db, kv } from "../../../server/db";
import { VOICE_CALL_PROVIDERS, type VoiceCallProvider } from "../contract";
import { voiceCallMachine, type VoiceCallStatus } from "../machine";
import { chosenOpenAiAccountId, readCallSettings, resolveOpenAiCallKey } from "./calls.settings";
import type { VoiceLines } from "./calls.lines";

dayjs.extend(utc);
dayjs.extend(timezone);

const OPEN_CALL_PREFIX = "CALLS:open:";
const DAILY_SPEND_KEY = "CALLS:daily-spend";
const SPEND_RETENTION_DAYS = 7;

interface OpenCallRecord {
  callId: string;
  botId: string;
  conversationId: string;
  provider: VoiceCallProvider;
  providerSessionId: string | null;
  status: VoiceCallStatus;
  startedAt: number;
  dayKey: string;
  activeSeconds: number;
  standbySeconds: number;
  costUsd: number;
}

const openCallSchema = z.object({
  callId: z.string().min(1),
  botId: z.string().min(1),
  conversationId: z.string().min(1),
  provider: z.enum(VOICE_CALL_PROVIDERS).catch("openai"),
  providerSessionId: z.string().nullable(),
  status: z.enum(voiceCallMachine.states),
  startedAt: z.number(),
  dayKey: z.string().min(1),
  activeSeconds: z.number(),
  standbySeconds: z.number(),
  costUsd: z.number(),
});

const dailySpendSchema = z.record(z.string(), z.number());

function openKey(callId: string): string {
  return `${OPEN_CALL_PREFIX}${callId}`;
}

export function localDayKey(timeZone: string, now: number): string {
  return dayjs(now).tz(timeZone).format("YYYY-MM-DD");
}

function writeKv(key: string, value: unknown): void {
  const encoded = JSON.stringify(value);
  db.insert(kv)
    .values({ key, value: encoded, expiresAt: null })
    .onConflictDoUpdate({ target: kv.key, set: { value: encoded, expiresAt: null } })
    .run();
}

function readOpenRecord(callId: string): OpenCallRecord | null {
  const row = db
    .select({ value: kv.value })
    .from(kv)
    .where(eq(kv.key, openKey(callId)))
    .get();
  if (!row) return null;
  try {
    return parseJson("Open voice call", row.value, openCallSchema);
  } catch {
    return null;
  }
}

function readAllOpenRecords(): OpenCallRecord[] {
  const rows = db
    .select({ value: kv.value })
    .from(kv)
    .where(like(kv.key, `${OPEN_CALL_PREFIX}%`))
    .all();
  const records: OpenCallRecord[] = [];
  for (const row of rows) {
    try {
      records.push(parseJson("Open voice call", row.value, openCallSchema));
    } catch {
      continue;
    }
  }
  return records;
}

function readDailySpendMap(): Record<string, number> {
  const row = db.select({ value: kv.value }).from(kv).where(eq(kv.key, DAILY_SPEND_KEY)).get();
  if (!row) return {};
  try {
    return parseJson("Voice call daily spend", row.value, dailySpendSchema);
  } catch {
    return {};
  }
}

function pruneDailySpend(
  spend: Record<string, number>,
  referenceDay: string,
): Record<string, number> {
  const cutoff = dayjs(referenceDay).subtract(SPEND_RETENTION_DAYS, "day");
  const next: Record<string, number> = {};
  for (const [day, amount] of Object.entries(spend)) {
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const parsed = dayjs(day);
    if (!parsed.isValid() || parsed.isBefore(cutoff, "day")) continue;
    next[day] = Math.round(amount * 10_000) / 10_000;
  }
  return next;
}

function addDailySpend(dayKey: string, costUsd: number): void {
  const spend = readDailySpendMap();
  if (costUsd > 0) {
    spend[dayKey] = Math.round(((spend[dayKey] ?? 0) + costUsd) * 10_000) / 10_000;
  }
  writeKv(DAILY_SPEND_KEY, pruneDailySpend(spend, dayKey));
}

export function createCallRecord(input: {
  botId: string;
  conversationId: string;
  startedAt: number;
  dayKey: string;
  provider?: VoiceCallProvider;
  callId?: string;
  providerSessionId?: string | null;
}): string {
  const callId = input.callId ?? randomUUID();
  const record: OpenCallRecord = {
    callId,
    botId: input.botId,
    conversationId: input.conversationId,
    provider: input.provider ?? "openai",
    providerSessionId: input.providerSessionId ?? null,
    status: "connecting",
    startedAt: input.startedAt,
    dayKey: input.dayKey,
    activeSeconds: 0,
    standbySeconds: 0,
    costUsd: 0,
  };
  writeKv(openKey(callId), record);
  return callId;
}

export function transitionCallRecord(
  callId: string,
  to: Exclude<VoiceCallStatus, "ended">,
  patch: Partial<Pick<OpenCallRecord, "providerSessionId" | "conversationId">> = {},
): boolean {
  const current = readOpenRecord(callId);
  if (!current || !voiceCallMachine.can(current.status, to)) return false;
  writeKv(openKey(callId), { ...current, ...patch, status: to });
  return true;
}

export function markCallLive(callId: string, providerSessionId: string): boolean {
  return transitionCallRecord(callId, "live", { providerSessionId });
}

export function saveCallUsage(
  callId: string,
  usage: { activeSeconds: number; standbySeconds?: number; costUsd: number },
): void {
  const current = readOpenRecord(callId);
  if (!current) return;
  writeKv(openKey(callId), {
    ...current,
    activeSeconds: usage.activeSeconds,
    ...(usage.standbySeconds !== undefined ? { standbySeconds: usage.standbySeconds } : {}),
    costUsd: usage.costUsd,
  });
}

export function updateCallConversation(callId: string, conversationId: string): void {
  const current = readOpenRecord(callId);
  if (!current) return;
  writeKv(openKey(callId), { ...current, conversationId });
}

export function markCallEnded(input: { callId: string; costUsd?: number }): boolean {
  const current = readOpenRecord(input.callId);
  if (!current || !voiceCallMachine.can(current.status, "ended")) return false;
  const finalCost = input.costUsd ?? current.costUsd;
  db.transaction(() => {
    addDailySpend(current.dayKey, finalCost);
    db.delete(kv)
      .where(eq(kv.key, openKey(input.callId)))
      .run();
  });
  return true;
}

export function readSpentTodayUsd(timeZone: string, now: number): number {
  const today = localDayKey(timeZone, now);
  const spend = readDailySpendMap();
  let total = spend[today] ?? 0;
  for (const record of readAllOpenRecords()) {
    if (record.dayKey === today) total += record.costUsd;
  }
  return Math.round(total * 10_000) / 10_000;
}

export async function cleanupOpenCallRows(input: {
  voiceLines: VoiceLines;
  resolveKey?: (providerId: string) => Promise<string | undefined>;
}): Promise<number> {
  const openRecords = readAllOpenRecords();
  if (openRecords.length === 0) return 0;
  const apiKey = input.voiceLines.openai.closeSession
    ? await resolveOpenAiBootKey(input.resolveKey)
    : undefined;
  let closed = 0;
  for (const row of openRecords) {
    if (row.providerSessionId && row.provider !== "deepgram" && apiKey) {
      await input.voiceLines.openai
        .closeSession?.(row.providerSessionId, apiKey)
        .catch((error: unknown) => {
          logger.warn({ error, callId: row.callId }, "Calls boot cleanup: failed to close line");
        });
    }
    if (markCallEnded({ callId: row.callId, costUsd: row.costUsd })) closed += 1;
  }
  return closed;
}

async function resolveOpenAiBootKey(
  resolveKey: ((providerId: string) => Promise<string | undefined>) | undefined,
): Promise<string | undefined> {
  const accountId = chosenOpenAiAccountId(readCallSettings());
  if (!accountId) return undefined;
  return resolveOpenAiCallKey(accountId, resolveKey).catch((error: unknown) => {
    logger.warn({ error }, "Calls boot cleanup: could not resolve OpenAI key");
    return undefined;
  });
}
