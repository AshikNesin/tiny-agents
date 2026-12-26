import { eq, inArray } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import { db, transition, voiceCalls } from "../../../server/db";
import { OPEN_VOICE_CALL_STATES } from "../../../shared/machines/voice-call";
import type { CallCaptionLine, VoiceCallEndReason } from "../contract";
import { chosenOpenAiAccountId, readCallSettings, resolveOpenAiCallKey } from "./calls.settings";
import type { VoiceLine } from "./voice-line";

export function createCallRow(input: {
  botId: string;
  conversationId: string;
  startedAt: number;
}): string {
  const inserted = db
    .insert(voiceCalls)
    .values({
      botId: input.botId,
      conversationId: input.conversationId,
      status: "connecting",
      startedAt: new Date(input.startedAt),
    })
    .returning({ id: voiceCalls.id })
    .get();
  return inserted.id;
}

export function markCallLive(callId: string, providerSessionId: string): boolean {
  return transition(db, voiceCalls, "live", eq(voiceCalls.id, callId), {
    providerSessionId,
  });
}

export function saveCallUsage(
  callId: string,
  usage: { activeSeconds: number; costUsd: number },
): void {
  db.update(voiceCalls).set(usage).where(eq(voiceCalls.id, callId)).run();
}

export function markCallEnded(input: {
  callId: string;
  endedAt: number;
  endReason: VoiceCallEndReason;
  activeSeconds?: number;
  standbySeconds?: number;
  costUsd?: number;
  transcript?: readonly CallCaptionLine[];
}): boolean {
  return transition(db, voiceCalls, "ended", eq(voiceCalls.id, input.callId), {
    endedAt: new Date(input.endedAt),
    endReason: input.endReason,
    ...(input.activeSeconds !== undefined ? { activeSeconds: input.activeSeconds } : {}),
    ...(input.standbySeconds !== undefined ? { standbySeconds: input.standbySeconds } : {}),
    ...(input.costUsd !== undefined ? { costUsd: input.costUsd } : {}),
    ...(input.transcript !== undefined ? { transcriptJson: JSON.stringify(input.transcript) } : {}),
  });
}

export async function cleanupOpenCallRows(input: {
  voiceLine: VoiceLine;
  resolveKey?: (providerId: string) => Promise<string | undefined>;
  now: () => number;
}): Promise<number> {
  const openRows = db
    .select()
    .from(voiceCalls)
    .where(inArray(voiceCalls.status, [...OPEN_VOICE_CALL_STATES]))
    .all();
  if (openRows.length === 0) return 0;
  const settings = readCallSettings();
  const accountId = chosenOpenAiAccountId(settings);
  const apiKey =
    accountId && input.voiceLine.closeSession
      ? await resolveOpenAiCallKey(accountId, input.resolveKey).catch((error: unknown) => {
          logger.warn({ error }, "Calls boot cleanup: could not resolve OpenAI key");
          return undefined;
        })
      : undefined;
  let closed = 0;
  for (const row of openRows) {
    if (row.providerSessionId && apiKey && input.voiceLine.closeSession) {
      await input.voiceLine.closeSession(row.providerSessionId, apiKey).catch((error: unknown) => {
        logger.warn({ error, callId: row.id }, "Calls boot cleanup: failed to close remote line");
      });
    }
    const moved = markCallEnded({
      callId: row.id,
      endedAt: input.now(),
      endReason: "server_restart",
    });
    if (moved) closed += 1;
  }
  return closed;
}
