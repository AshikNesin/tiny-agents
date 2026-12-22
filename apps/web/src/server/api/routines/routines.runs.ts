import { oneLine } from "@tiny-agents/std";
import { and, desc, eq, inArray, isNotNull, lt, notInArray } from "drizzle-orm";
import {
  RUN_TOOL_CALL_LIMIT,
  finishedReplyTo,
  type AgentRuntime,
  type ChatState,
  type FinishedReply,
} from "@tiny-agents/agent";
import { db, routineEvents, routineRuns, type RoutineRun } from "../../db";
import {
  routineRunMachine,
  type RoutineRunStatus,
  type SettledRoutineRunStatus,
} from "../../../shared/machines/routine-run";
import type { RoutineTrigger } from "../../../shared/api/routines";
import { isNothingNew, NOTHING_NEW } from "../../../shared/checkin";

const KEEP_RUNS_PER_ROUTINE = 50;
export const OUTPUT_PREVIEW_CHARS = 2000;
const ERROR_PREVIEW_CHARS = 500;

export function runRequestId(routineId: string, scheduledFor: Date): string {
  return `routine:${routineId}:${scheduledFor.toISOString()}`;
}

export function preview(text: string, max: number): string {
  return oneLine(text).slice(0, max);
}

type InitialStatus = (typeof routineRunMachine.initial)[number];

export interface RunSlot {
  routineId: string;
  scheduledFor: Date;
  trigger: RoutineTrigger;
}

export interface StartedRun {
  id: string;
  requestId: string;
}

export function insertRun(
  slot: RunSlot,
  status: InitialStatus,
  fields: Partial<Pick<RoutineRun, "output" | "error" | "checkState">> = {},
  now: Date = new Date(),
): StartedRun | undefined {
  const requestId = runRequestId(slot.routineId, slot.scheduledFor);
  const [row] = db
    .insert(routineRuns)
    .values({
      ...slot,
      requestId,
      status,
      startedAt: now,
      ...(status === "running" ? {} : { finishedAt: now }),
      ...fields,
    })
    .onConflictDoNothing()
    .returning({ id: routineRuns.id })
    .all();
  return row ? { id: row.id, requestId } : undefined;
}

export function hasRunningRun(routineId: string): boolean {
  const row = db
    .select({ id: routineRuns.id })
    .from(routineRuns)
    .where(and(eq(routineRuns.routineId, routineId), eq(routineRuns.status, "running")))
    .get();
  return row !== undefined;
}

export async function setRunConversation(runId: string, conversationId: number): Promise<void> {
  await db
    .update(routineRuns)
    .set({ conversationId: String(conversationId) })
    .where(eq(routineRuns.id, runId));
}

export async function settleRun(
  id: string,
  status: SettledRoutineRunStatus,
  data: Partial<Pick<RoutineRun, "error" | "output" | "tokens">> = {},
): Promise<boolean> {
  const from: RoutineRunStatus[] = routineRunMachine.sourcesOf(status);
  const updated = await db
    .update(routineRuns)
    .set({ ...data, status, finishedAt: new Date() })
    .where(and(eq(routineRuns.id, id), inArray(routineRuns.status, from)))
    .returning({ id: routineRuns.id });
  return updated.length === 1;
}

export async function cancelRunning(routineId: string, reason: string): Promise<void> {
  await db
    .update(routineRuns)
    .set({ status: "cancelled", finishedAt: new Date(), error: reason })
    .where(
      and(
        eq(routineRuns.routineId, routineId),
        inArray(routineRuns.status, routineRunMachine.sourcesOf("cancelled")),
      ),
    );
}

export async function pruneRuns(routineId: string): Promise<void> {
  const keep = await db
    .select({ id: routineRuns.id })
    .from(routineRuns)
    .where(eq(routineRuns.routineId, routineId))
    .orderBy(desc(routineRuns.scheduledFor))
    .limit(KEEP_RUNS_PER_ROUTINE);
  if (keep.length < KEEP_RUNS_PER_ROUTINE) return;
  const kept = keep.map((run) => run.id);
  await db
    .delete(routineRuns)
    .where(and(eq(routineRuns.routineId, routineId), notInArray(routineRuns.id, kept)));
  await db
    .delete(routineEvents)
    .where(
      and(
        eq(routineEvents.routineId, routineId),
        isNotNull(routineEvents.runId),
        notInArray(routineEvents.runId, kept),
      ),
    );
}

const RECENT_RESULTS = 3;
const RECENT_RESULT_CHARS = 500;

export async function recentResults(
  routineId: string,
  before: Date,
): Promise<{ scheduledFor: Date; output: string }[]> {
  const rows = await db
    .select({ scheduledFor: routineRuns.scheduledFor, output: routineRuns.output })
    .from(routineRuns)
    .where(
      and(
        eq(routineRuns.routineId, routineId),
        eq(routineRuns.status, "delivered"),
        lt(routineRuns.scheduledFor, before),
      ),
    )
    .orderBy(desc(routineRuns.scheduledFor))
    .limit(RECENT_RESULTS);
  return rows.flatMap((row) =>
    row.output
      ? [{ scheduledFor: row.scheduledFor, output: preview(row.output, RECENT_RESULT_CHARS) }]
      : [],
  );
}

const CREDENTIAL_TOOLS: ReadonlySet<string> = new Set(["request_credentials"]);

function refusalReason(tools: string[], askOnly: ReadonlySet<string>): string {
  const signIn = tools.filter((tool) => CREDENTIAL_TOOLS.has(tool));
  const rest = tools.filter((tool) => !CREDENTIAL_TOOLS.has(tool));
  const allowable = rest.filter((tool) => !askOnly.has(tool));
  const never = rest.filter((tool) => askOnly.has(tool));
  const list = (names: string[]) => names.map((name) => `\`${name}\``).join(", ");
  const parts: string[] = [];
  if (signIn.length > 0) {
    parts.push(
      "Needs a sign-in nobody can type during a routine run; save the login in the Vault and turn on Use in schedules.",
    );
  }
  if (allowable.length > 0) {
    parts.push(
      `Needs approval for ${list(allowable)}, and a routine run can't ask. Ask the bot to add ${allowable.length === 1 ? "it" : "them"} to this routine's allowed tools; you approve that once.`,
    );
  }
  if (never.length > 0) {
    parts.push(`${list(never)} always asks for approval, so routines can't use it.`);
  }
  return parts.join(" ");
}

export type ReplyVerdict =
  | { status: "delivered"; text: string; alreadySent: boolean }
  | { status: "quiet" }
  | { status: "needs_you"; reason: string; text: string }
  | { status: "failed"; reason: string };

function overBudgetReason(tokens: number, budget: number): string {
  const k = (value: number) => `${Math.round(value / 1000)}k`;
  return (
    `Used ${k(tokens)} tokens, over the ${k(budget)} budget a run gets, so it was stopped ` +
    `early. Make the prompt narrower (fewer pages, smaller results) or run it less often.`
  );
}

const RUN_CAP_REASON =
  `Made ${RUN_TOOL_CALL_LIMIT} tool calls, the most one run may make, so it was stopped early. ` +
  `Split the routine or ask for less per run.`;

export function judgeReply(
  reply: FinishedReply,
  { tokens, budget, askOnly }: { tokens?: number; budget: number; askOnly: ReadonlySet<string> },
): ReplyVerdict {
  const overBudget =
    tokens !== undefined && tokens >= budget ? overBudgetReason(tokens, budget) : undefined;
  if (reply.error !== undefined) {
    return {
      status: "failed",
      reason: preview([overBudget, reply.error].filter(Boolean).join(" "), ERROR_PREVIEW_CHARS),
    };
  }
  const text = reply.text.trim();
  const reasons = [
    overBudget,
    reply.stoppedBy === "runCap" ? RUN_CAP_REASON : undefined,
    reply.blocked,
    reply.refused?.length ? refusalReason(reply.refused, askOnly) : undefined,
  ].filter((reason): reason is string => reason !== undefined);
  if (reasons.length > 0) {
    return { status: "needs_you", reason: preview(reasons.join(" "), ERROR_PREVIEW_CHARS), text };
  }
  const sent = (reply.sent?.length ?? 0) > 0;
  if (isNothingNew(text) || (sent && text.endsWith(NOTHING_NEW))) {
    return sent ? { status: "delivered", text: "", alreadySent: true } : { status: "quiet" };
  }
  if (!text && !sent) {
    return { status: "failed", reason: "The run ended without a reply." };
  }
  return { status: "delivered", text, alreadySent: sent };
}

const DISCOVERY_TOOLS: ReadonlySet<string> = new Set(["call_tool", "find_tools", "codemode"]);

export function toolsUsed(state: Pick<ChatState, "messages">, requestId: string): string[] | null {
  const start = state.messages.findIndex(
    (message) => message.role === "user" && message.requestId === requestId,
  );
  if (start === -1) return [];
  const used = new Set<string>();
  for (const message of state.messages.slice(start + 1)) {
    if (message.role === "user") break;
    for (const call of message.toolCalls ?? []) {
      if (call.name === "codemode") return null;
      if (call.name === "call_tool") {
        const named = call.args.name ?? call.args.tool;
        if (typeof named === "string") used.add(named);
        continue;
      }
      if (!DISCOVERY_TOOLS.has(call.name)) used.add(call.name);
    }
  }
  return [...used].sort();
}

export function outcomeOf(
  state: Pick<ChatState, "messages" | "busy" | "queued">,
  requestId: string,
): ReturnType<typeof finishedReplyTo> {
  return finishedReplyTo(state, requestId);
}

export type RunsRuntime = Pick<
  AgentRuntime,
  "isBusy" | "readChat" | "listCapabilities" | "usedTokens"
>;
