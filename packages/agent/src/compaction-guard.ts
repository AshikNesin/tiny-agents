import type { Context } from "@earendil-works/chord/context";
import type { Message } from "@earendil-works/pi-ai";
import {
  calculateContextTokens,
  estimateContextTokens,
} from "@earendil-works/pi-ai/utils/estimate";
import {
  AgentDoc,
  CompactionTask,
  defineExtension,
  hook,
  LiveDoc,
  type ConversationId,
  type Cursor,
  type EntryRecord,
  type Extension,
  type HookApi,
} from "@earendil-works/pi-durable";
import { CONTEXT_CEILING_TOKENS } from "./context-ceiling";

export const COMPACTION_GUARD = "compaction-guard";

const MIN_GROWTH_TOKENS = 1_024;
const GROWTH_SHARE = 0.05;
const INEFFECTIVE_SHARE = 0.7;
const INEFFECTIVE_LIMIT = 2;
const FAILURE_LIMIT = 2;
const HISTORY_PAGE = 200;
const HISTORY_PAGES = 2;

export type CompactionVerdict = "compact" | "wait" | "ineffective";

function measuredAfter(entries: readonly EntryRecord[], from: number): number | undefined {
  for (const entry of entries.slice(from + 1)) {
    if (entry.kind !== "pi.assistant") continue;
    for (const message of entry.model ?? []) {
      if (message.role !== "assistant" || message.stopReason === "error") continue;
      if (message.stopReason === "aborted") continue;
      const tokens = calculateContextTokens(message.usage);
      if (tokens > 0) return tokens;
    }
  }
  return undefined;
}

export function compactionVerdict(
  entries: readonly EntryRecord[],
  budget: number,
): CompactionVerdict {
  const after: (number | undefined)[] = [];
  entries.forEach((entry, index) => {
    if (entry.kind === "pi.compaction") after.push(measuredAfter(entries, index));
  });
  const recent = after.slice(-INEFFECTIVE_LIMIT);
  const ineffective = (tokens: number | undefined) =>
    tokens !== undefined && tokens >= INEFFECTIVE_SHARE * budget;
  if (recent.length === INEFFECTIVE_LIMIT && recent.every(ineffective)) return "ineffective";
  if (after.length === 0) return "compact";
  const last = after[after.length - 1];
  if (last === undefined) return "wait";
  const messages: Message[] = entries.flatMap((entry) => entry.model ?? []);
  const grown = estimateContextTokens(messages).tokens - last;
  return grown < Math.max(MIN_GROWTH_TOKENS, GROWTH_SHARE * budget) ? "wait" : "compact";
}

async function sinceReset(api: HookApi, context: Context): Promise<EntryRecord[]> {
  const newest: EntryRecord[] = [];
  let cursor: Cursor | undefined;
  for (let page = 0; page < HISTORY_PAGES; page++) {
    const result = await api.entries({ order: "descending" }, HISTORY_PAGE, cursor, context);
    newest.push(...result.items);
    if (result.next === undefined) break;
    cursor = result.next;
  }
  const reset = newest.findIndex((entry) => entry.kind === "pi.reset");
  return (reset === -1 ? newest : newest.slice(0, reset)).reverse();
}

async function budgetOf(api: HookApi, context: Context): Promise<number | undefined> {
  const agent = await api.snapshot(AgentDoc, api.conversationId, context);
  const model = agent?.model && api.models.getModel(agent.model.provider, agent.model.modelId);
  const window = model?.contextWindow ?? 0;
  return window > 0 ? Math.min(window, CONTEXT_CEILING_TOKENS) : undefined;
}

export function createCompactionGuardExtension(report: (error: unknown) => void): Extension {
  const failures = new Map<ConversationId, { taskId: string; count: number }>();
  const warned = new Set<ConversationId>();

  async function failedTooOften(api: HookApi, context: Context): Promise<boolean> {
    const id = api.conversationId;
    const failure = (await api.snapshot(LiveDoc, id, context))?.compactionFailure;
    if (!failure) {
      failures.delete(id);
      return false;
    }
    const seen = failures.get(id);
    const taskId = String(failure.taskId);
    const count = seen?.taskId === taskId ? seen.count : (seen?.count ?? 0) + 1;
    failures.set(id, { taskId, count });
    return count >= FAILURE_LIMIT;
  }

  function warnOnce(id: ConversationId, why: string): void {
    if (warned.has(id)) return;
    warned.add(id);
    report(
      new Error(
        `Automatic summarizing is off for conversation ${id}: ${why}. It turns back on once a summary ` +
          "made on overflow or on request shrinks the chat.",
      ),
    );
  }

  return defineExtension({
    name: COMPACTION_GUARD,
    hooks: [
      hook(CompactionTask, {
        beforeCompact: async ({ reason }, api, context) => {
          if (reason !== "threshold") return undefined;
          const id = api.conversationId;
          if (await failedTooOften(api, context)) {
            warnOnce(id, `the last ${FAILURE_LIMIT} summaries failed`);
            return { decline: true };
          }
          const budget = await budgetOf(api, context);
          if (budget === undefined) return undefined;
          const verdict = compactionVerdict(await sinceReset(api, context), budget);
          if (verdict === "compact") {
            warned.delete(id);
            return undefined;
          }
          if (verdict === "ineffective") {
            warnOnce(
              id,
              `the last ${INEFFECTIVE_LIMIT} summaries left it at 70% or more of its budget`,
            );
          }
          return { decline: true };
        },
      }),
    ],
  });
}
