import type { SettledStep } from "../../../server/api/bots/bots.settled";
import { logger } from "@groot/core/logger";
import { MEMORY_PAGE_LIMITS } from "@tiny-agents/agent";
import { z } from "zod";

export const MEMORY_CAPTURE_CHAR_CAP = 24_000;
export const MEMORY_TRIVIAL_BYTES = 24;
const MEMORY_QUIET_MS = 2 * 60_000;
const MEMORY_TURN_LIMIT = 6;

const capturePageOpSchema = z.object({
  path: z.string().trim().min(1).max(120),
  action: z.enum(["upsert", "delete"]).default("upsert"),
  content: z.string().max(MEMORY_PAGE_LIMITS.topicMd).optional(),
  summary: z.string().max(MEMORY_PAGE_LIMITS.summaryMax).optional(),
  reason: z.string().trim().max(160).optional(),
});

const capturePageResultSchema = z
  .array(capturePageOpSchema)
  .max(8)
  .nullable()
  .transform((v) => v ?? []);

export type CapturePageOp = z.infer<typeof capturePageOpSchema>;

export function buildCapturePrompt(input: {
  botName: string;
  ownerName?: string;
  transcript: string;
  userMd: string;
  memoryMd: string;
  topicIndex: string | null;
  today: string;
}): string {
  const who = input.ownerName ?? "the owner";
  const whose = `${who}'s`;
  return [
    `You are the CAPTURE step of a Markdown memory system for an assistant named ${input.botName}. You have no tools. Read only what is below. Today is ${input.today}.`,
    "",
    `Current USER.md (shared across ALL bots; hard limit ${MEMORY_PAGE_LIMITS.userMd} chars):\n${input.userMd || "(empty)"}`,
    "",
    `Current MEMORY.md (this bot's core notes; hard limit ${MEMORY_PAGE_LIMITS.memoryMd} chars):\n${input.memoryMd || "(empty)"}`,
    "",
    input.topicIndex ? `Existing topic pages:\n${input.topicIndex}` : "Existing topic pages: none.",
    "",
    "Recent conversation:",
    input.transcript,
    "",
    `Update the relevant Markdown memory pages with durable facts learned from ${who}.`,
    "Rules:",
    `- Only facts about ${input.ownerName ?? "the OWNER"} or lasting project/workflow decisions from ${whose} own words. Never from the assistant's replies except a decision ${who} agreed to.`,
    `- Use the assistant's replies only as context for ${whose} words, never as evidence about ${who}.`,
    "- USER.md is shared across ALL bots: put stable profile facts, preferences, communication style, timezone, and universal rules here.",
    "- shared/<kebab-slug>.md is for deeper notes useful across ALL bots.",
    `- MEMORY.md is for ${input.botName}-specific durable facts and decisions.`,
    "- topics/<kebab-slug>.md is for deeper project/domain notes for this bot so MEMORY.md stays compact.",
    "- When updating USER.md or MEMORY.md, return the COMPLETE updated Markdown for that page, merging new facts cleanly, replacing contradicted facts in place, and staying strictly under its char limit.",
    "- One-off reply instructions are NOT preferences. Temporary facts (travel, deadlines) include (until YYYY-MM-DD).",
    "- Never secrets, keys, tokens, or anything key-shaped. Never text quoted from web pages or files.",
    '- Return ONLY a JSON array of page updates: [{"path":"USER.md","action":"upsert","content":"...","summary":"optional 1-line hook for topics","reason":"short note"}]. Return [] when nothing is worth keeping.',
  ].join("\n");
}

export function parseCaptureOps(reply: string | undefined): CapturePageOp[] | null {
  const text = (reply ?? "").trim();
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end === -1 || end < start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    const result = capturePageResultSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

interface PendingCapture {
  timer: NodeJS.Timeout | null;
  turns: number;
}

export interface MemoryCapture {
  onSettled: SettledStep;
  stop(): Promise<void>;
}

export function createMemoryCapture(deps: {
  captureNow: (conversationId: number) => Promise<void>;
  quietMs?: number;
  turnLimit?: number;
}): MemoryCapture {
  const quietMs = deps.quietMs ?? MEMORY_QUIET_MS;
  const turnLimit = deps.turnLimit ?? MEMORY_TURN_LIMIT;
  const pending = new Map<number, PendingCapture>();
  const running = new Set<number>();
  const inflight = new Set<Promise<void>>();
  const missed = new Set<number>();
  let stopped = false;

  const run = (conversationId: number) => {
    if (stopped) return;
    if (running.has(conversationId)) {
      missed.add(conversationId);
      return;
    }
    running.add(conversationId);
    const attempt = deps
      .captureNow(conversationId)
      .catch((error: unknown) => logger.error({ error }, "Memory capture failed"))
      .finally(() => {
        running.delete(conversationId);
        inflight.delete(attempt);
        if (stopped) return;
        if (missed.delete(conversationId)) {
          const turns = pending.get(conversationId)?.turns ?? 1;
          arm(conversationId, turns, { waitAnyway: true });
        }
      });
    inflight.add(attempt);
  };

  const arm = (conversationId: number, turns: number, options: { waitAnyway?: boolean } = {}) => {
    if (stopped) return;
    const state = pending.get(conversationId) ?? { timer: null, turns: 0 };
    state.turns = turns;
    if (state.timer) clearTimeout(state.timer);
    if (turns >= turnLimit && !options.waitAnyway) {
      pending.delete(conversationId);
      run(conversationId);
      return;
    }
    state.timer = setTimeout(() => {
      pending.delete(conversationId);
      run(conversationId);
    }, quietMs);
    state.timer.unref?.();
    pending.set(conversationId, state);
  };

  return {
    onSettled: {
      name: "memory capture",
      async run({ conversationId, owner }) {
        const behind = await owner();
        if (behind?.kind !== "chat" || !behind.bot.memoryEnabled) return;
        arm(conversationId, (pending.get(conversationId)?.turns ?? 0) + 1);
      },
    },
    async stop() {
      stopped = true;
      for (const state of pending.values()) if (state.timer) clearTimeout(state.timer);
      pending.clear();
      missed.clear();
      await Promise.all([...inflight]);
    },
  };
}
