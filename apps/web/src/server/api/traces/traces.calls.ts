import { desc, lt } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import type { StopReason, Usage } from "@earendil-works/pi-ai";
import { db, llmCalls, type LlmCall } from "../../db";

const LLM_CALL_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const ERROR_MAX = 200;

interface LlmCallRecord {
  purpose: string;
  botId?: string | undefined;
  modelId?: string | undefined;
  provider?: string | undefined;
  model?: string | undefined;
  usage?: Partial<Usage> | undefined;
  durationMs?: number | undefined;
  outcome: LlmCall["outcome"];
  error?: string | undefined;
}

const count = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;

async function recordLlmCall(call: LlmCallRecord): Promise<void> {
  try {
    const now = Date.now();
    await db.insert(llmCalls).values({
      purpose: call.purpose.slice(0, 60),
      botId: call.botId ?? null,
      modelId: call.modelId ?? null,
      provider: call.provider ?? null,
      model: call.model ?? null,
      inputTokens: count(call.usage?.input),
      outputTokens: count(call.usage?.output),
      cacheReadTokens: count(call.usage?.cacheRead),
      cacheWriteTokens: count(call.usage?.cacheWrite),
      costUsd: Number.isFinite(call.usage?.cost?.total) ? (call.usage?.cost?.total ?? 0) : 0,
      durationMs: call.durationMs === undefined ? null : Math.round(call.durationMs),
      outcome: call.outcome,
      error: call.error ? call.error.slice(0, ERROR_MAX) : null,
      createdAt: new Date(now),
    });
    await db.delete(llmCalls).where(lt(llmCalls.createdAt, new Date(now - LLM_CALL_RETENTION_MS)));
  } catch (error) {
    logger.warn({ error, purpose: call.purpose }, "Traces: could not record a side-call");
  }
}

export function startLlmCall(
  call: Omit<LlmCallRecord, "usage" | "durationMs" | "outcome" | "error">,
) {
  const startedAt = performance.now();
  const record = (result: Pick<LlmCallRecord, "usage" | "outcome" | "error">) =>
    recordLlmCall({ ...call, durationMs: performance.now() - startedAt, ...result });
  return {
    replied: (reply: { stopReason: StopReason; usage?: Usage; errorMessage?: string }) =>
      record({
        usage: reply.usage,
        outcome:
          reply.stopReason === "aborted"
            ? "aborted"
            : reply.stopReason === "error"
              ? "error"
              : "ok",
        error: reply.errorMessage,
      }),
    threw: (error: unknown) =>
      record({ outcome: "error", error: error instanceof Error ? error.message : String(error) }),
    timedOut: () => record({ outcome: "timeout" }),
  };
}

export async function listLlmCalls(options: { before?: number; limit: number }) {
  return db.query.llmCalls.findMany({
    where: options.before ? lt(llmCalls.createdAt, new Date(options.before)) : undefined,
    orderBy: [desc(llmCalls.createdAt)],
    limit: options.limit,
    with: { bot: { columns: { id: true, name: true } } },
  });
}
